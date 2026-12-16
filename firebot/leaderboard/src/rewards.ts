// Placement rewards: the leaderboard service creates the first, second and third place channel
// point rewards and opens one place at a time, so a viewer cannot redeem second before first.
import * as fs from "node:fs";
import * as path from "node:path";

export const SETTINGS_FILE = "placement-rewards.json";
const DEFAULT_TITLES = ["First", "Second", "Third"];
const DEFAULT_COSTS = [100, 100, 100];
const TRIES = 3;
const RETRY_MS = 2000;

interface Logger {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}

// The part of Firebot's custom channel reward that the service reads and changes.
export interface Reward {
  id: string;
  title: string;
  prompt?: string;
  cost: number;
  backgroundColor?: string;
  isEnabled: boolean;
  isPaused: boolean;
  isInStock?: boolean;
  isUserInputRequired?: boolean;
  shouldRedemptionsSkipRequestQueue: boolean;
  maxPerStreamSetting: { isEnabled: boolean; maxPerStream: number };
  maxPerUserPerStreamSetting?: { isEnabled: boolean; maxPerUserPerStream: number };
  globalCooldownSetting?: { isEnabled: boolean; globalCooldownSeconds: number };
}

export interface RewardModules {
  logger?: Logger;
  eventManager?: { on?: (name: string, callback: (event: TriggeredEvent) => void) => unknown };
  twitchApi?: {
    streams?: { getStreamersCurrentStream?: () => Promise<unknown | null> };
    channelRewards?: {
      getCustomChannelRewards?: (onlyManageable?: boolean) => Promise<Reward[] | null>;
      createCustomChannelReward?: (reward: Omit<Reward, "id">) => Promise<Reward | null>;
      updateCustomChannelReward?: (reward: Reward) => Promise<boolean>;
    };
  };
}

// What Firebot's event manager emits for each event it triggers.
interface TriggeredEvent {
  event?: { id?: string };
  source?: { id?: string };
  meta?: { rewardId?: unknown };
}

interface Settings {
  enabled: boolean;
  titles: string[];
  costs: number[];
}

// @spec LBR-001, LBR-002, LBR-003, LBR-004
export function readSettings(dir: string): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, SETTINGS_FILE), "utf8"));
  } catch {
    return { enabled: false, titles: DEFAULT_TITLES, costs: DEFAULT_COSTS };
  }
  const file = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const titles = file.titles;
  const costs = file.costs;
  const goodTitles = Array.isArray(titles) && titles.length === 3 && titles.every((title) => typeof title === "string" && title.trim() !== "");
  const goodCosts = Array.isArray(costs) && costs.length === 3 && costs.every((cost) => Number.isInteger(cost) && cost > 0);
  return {
    enabled: file.enabled === true,
    titles: goodTitles ? (titles as string[]).map((title) => title.trim()) : DEFAULT_TITLES,
    costs: goodCosts ? (costs as number[]) : DEFAULT_COSTS,
  };
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Change = "online" | "offline" | "start" | { redeemed: string };

export class PlacementRewards {
  private chain: Promise<void> = Promise.resolve();
  // The reward IDs of the places as last seen, so that a redemption of another reward is ignored.
  private ids = new Set<string>();

  constructor(
    private readonly modules: RewardModules,
    private readonly dir: string,
    private readonly retryMs: number,
  ) {}

  // Resolves once every change asked for so far has finished.
  async idle(): Promise<void> {
    let seen: Promise<void>;
    do {
      seen = this.chain;
      await seen;
    } while (seen !== this.chain);
  }

  // @spec LBR-013, LBR-014, LBR-015, LBR-016, LBR-017
  handle(event: TriggeredEvent): void {
    if (event.source?.id !== undefined && event.source.id !== "twitch") return;
    const id = event.event?.id;
    if (id === "stream-online") this.enqueue("online");
    else if (id === "stream-offline") this.enqueue("offline");
    else if (id === "channel-reward-redemption") {
      const rewardId = event.meta?.rewardId;
      if (typeof rewardId === "string" && this.ids.has(rewardId)) this.enqueue({ redeemed: rewardId });
    }
  }

  enqueue(change: Change): void {
    // One change at a time, in the order asked for, so two redemptions never interleave.
    this.chain = this.chain.then(() => this.apply(change)).catch((error) => this.log("warn", `Placement rewards: ${String(error)}`));
  }

  private log(level: "info" | "warn" | "error", message: string): void {
    this.modules.logger?.[level]?.(message);
  }

  // @spec LBR-020
  private async apply(change: Change): Promise<void> {
    const settings = readSettings(this.dir);
    if (!settings.enabled) return;
    const api = this.modules.twitchApi!.channelRewards!;
    let live = change !== "offline";
    if (change === "start") {
      try {
        live = !!(await this.modules.twitchApi!.streams!.getStreamersCurrentStream!());
      } catch (error) {
        // @spec LBR-019
        this.log("warn", `Placement rewards: could not tell whether the stream is live (${String(error)}).`);
        return;
      }
    }
    const places = await this.find(api, settings, live);
    if (!places) return;
    this.ids = new Set(places.flatMap((place) => (place ? [place.id] : [])));
    // @spec LBR-008, LBR-009, LBR-010, LBR-011, LBR-012
    const redeemedNow = typeof change === "object" ? change.redeemed : undefined;
    let open = 0;
    if (change !== "online") {
      open = places.findIndex((place) => place && place.isInStock !== false && place.id !== redeemedNow);
      if (open === -1) open = places.length;
    }
    for (let index = 0; index < places.length; index += 1) {
      const place = places[index];
      if (!place) continue;
      const wanted = live ? { isEnabled: true, isPaused: index > open } : { isEnabled: false, isPaused: place.isPaused };
      if (place.isEnabled === wanted.isEnabled && place.isPaused === wanted.isPaused) continue;
      // A place is never opened after one that could not be changed.
      if (!(await this.change(api, { ...place, ...wanted }))) return;
    }
  }

  // The three place rewards in order, creating the missing ones while live; undefined for a place
  // that is missing or that Firebot cannot change. Null when Twitch could not be asked.
  // @spec LBR-005, LBR-006, LBR-007
  private async find(
    api: NonNullable<NonNullable<RewardModules["twitchApi"]>["channelRewards"]>,
    settings: Settings,
    create: boolean,
  ): Promise<(Reward | undefined)[] | null> {
    const all = await api.getCustomChannelRewards!();
    const mine = await api.getCustomChannelRewards!(true);
    if (!all || !mine) {
      this.log("warn", "Placement rewards: Twitch did not list the channel point rewards.");
      return null;
    }
    const places: (Reward | undefined)[] = [];
    for (let index = 0; index < settings.titles.length; index += 1) {
      const title = settings.titles[index]!;
      const existing = all.find((reward) => sameTitle(reward.title, title));
      const changeable = existing && mine.find((reward) => reward.id === existing.id);
      if (existing && !changeable) {
        this.log("warn", `Placement rewards: "${title}" was not made by Firebot, so it cannot be changed. Delete it on Twitch to let the service make it.`);
        places.push(undefined);
      } else if (changeable) {
        places.push(changeable);
      } else if (create) {
        const made = await api.createCustomChannelReward!({
          title,
          prompt: `Be number ${index + 1} to redeem this stream. Places open in order.`,
          cost: settings.costs[index]!,
          backgroundColor: "#9146FF",
          isEnabled: true,
          isPaused: index > 0,
          isUserInputRequired: false,
          shouldRedemptionsSkipRequestQueue: true,
          maxPerStreamSetting: { isEnabled: true, maxPerStream: 1 },
          maxPerUserPerStreamSetting: { isEnabled: false, maxPerUserPerStream: 0 },
          globalCooldownSetting: { isEnabled: false, globalCooldownSeconds: 0 },
        });
        if (!made) this.log("warn", `Placement rewards: Twitch did not create "${title}".`);
        places.push(made ?? undefined);
      } else {
        places.push(undefined);
      }
    }
    return places;
  }

  // @spec LBR-018
  private async change(
    api: NonNullable<NonNullable<RewardModules["twitchApi"]>["channelRewards"]>,
    reward: Reward,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= TRIES; attempt += 1) {
      try {
        if (await api.updateCustomChannelReward!(reward)) return true;
      } catch {
        // Counted as a refused change.
      }
      if (attempt < TRIES) await wait(this.retryMs);
    }
    this.log("warn", `Placement rewards: Twitch refused to change "${reward.title}" after ${TRIES} tries.`);
    return false;
  }
}

// @spec LBR-013, LBR-020
export function startPlacementRewards(
  modules: RewardModules | undefined,
  dir: string,
  retryMs: number = RETRY_MS,
): PlacementRewards | undefined {
  const channelRewards = modules?.twitchApi?.channelRewards;
  const on = modules?.eventManager?.on;
  if (!modules || !on || !channelRewards?.getCustomChannelRewards || !channelRewards.updateCustomChannelReward) return undefined;
  const rewards = new PlacementRewards(modules, dir, retryMs);
  modules.eventManager!.on!("event-triggered", (event) => rewards.handle(event));
  rewards.enqueue("start");
  return rewards;
}
