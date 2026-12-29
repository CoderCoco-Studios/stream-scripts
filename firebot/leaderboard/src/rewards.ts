// Placement rewards: the leaderboard service creates the single First? channel point reward, shows
// it while the stream is live and hides it otherwise. Twitch's own limits close it after the last
// place and refuse a second redemption by the same viewer.
import * as fs from "node:fs";
import * as path from "node:path";

export const SETTINGS_FILE = "placement-rewards.json";
const DEFAULT_TITLE = "First?";
const DEFAULT_COST = 100;
const DEFAULT_PLACES = 10;
const MAX_PLACES = 1000;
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
  title: string;
  cost: number;
  places: number;
}

// @spec LBR-001, LBR-002, LBR-003, LBR-004
export function readSettings(dir: string): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, SETTINGS_FILE), "utf8"));
  } catch {
    return { enabled: false, title: DEFAULT_TITLE, cost: DEFAULT_COST, places: DEFAULT_PLACES };
  }
  const file = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const { title, cost, places } = file;
  return {
    enabled: file.enabled === true,
    title: typeof title === "string" && title.trim() !== "" ? title.trim() : DEFAULT_TITLE,
    cost: Number.isInteger(cost) && (cost as number) > 0 ? (cost as number) : DEFAULT_COST,
    places: Number.isInteger(places) && (places as number) >= 1 && (places as number) <= MAX_PLACES ? (places as number) : DEFAULT_PLACES,
  };
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Change = "online" | "offline" | "start";

type RewardsApi = NonNullable<NonNullable<RewardModules["twitchApi"]>["channelRewards"]>;

export class PlacementRewards {
  private chain: Promise<void> = Promise.resolve();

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

  // The reward is changed on no event but these two.
  // @spec LBR-010, LBR-011, LBR-012
  handle(event: TriggeredEvent): void {
    if (event.source?.id !== undefined && event.source.id !== "twitch") return;
    const id = event.event?.id;
    if (id === "stream-online") this.enqueue("online");
    else if (id === "stream-offline") this.enqueue("offline");
  }

  enqueue(change: Change): void {
    // One change at a time, in the order asked for.
    this.chain = this.chain.then(() => this.apply(change)).catch((error) => this.log("warn", `Placement rewards: ${String(error)}`));
  }

  private log(level: "info" | "warn" | "error", message: string): void {
    this.modules.logger?.[level]?.(message);
  }

  // @spec LBR-009, LBR-015
  private async apply(change: Change): Promise<void> {
    const settings = readSettings(this.dir);
    if (!settings.enabled) return;
    const api = this.modules.twitchApi!.channelRewards!;
    let live = change !== "offline";
    if (change === "start") {
      try {
        live = !!(await this.modules.twitchApi!.streams!.getStreamersCurrentStream!());
      } catch (error) {
        // @spec LBR-014
        this.log("warn", `Placement rewards: could not tell whether the stream is live (${String(error)}).`);
        return;
      }
    }
    const found = await this.find(api, settings, live);
    if (!found) return;
    // @spec LBR-008, LBR-011
    const wanted: Reward = live
      ? {
          ...found,
          isEnabled: true,
          isPaused: false,
          maxPerStreamSetting: { isEnabled: true, maxPerStream: settings.places },
          maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
        }
      : { ...found, isEnabled: false };
    if (JSON.stringify(wanted) === JSON.stringify(found)) return;
    await this.change(api, wanted);
  }

  // The reward, creating it while live; undefined when it is missing or Firebot cannot change it.
  // Null when Twitch could not be asked.
  // @spec LBR-005, LBR-006, LBR-007
  private async find(api: RewardsApi, settings: Settings, create: boolean): Promise<Reward | undefined | null> {
    const all = await api.getCustomChannelRewards!();
    const mine = await api.getCustomChannelRewards!(true);
    if (!all || !mine) {
      this.log("warn", "Placement rewards: Twitch did not list the channel point rewards.");
      return null;
    }
    const { title } = settings;
    const existing = all.find((reward) => sameTitle(reward.title, title));
    const changeable = existing && mine.find((reward) => reward.id === existing.id);
    if (existing && !changeable) {
      this.log("warn", `Placement rewards: "${title}" was not made by Firebot, so it cannot be changed. Delete it on Twitch to let the service make it.`);
      return undefined;
    }
    if (changeable) return changeable;
    if (!create) return undefined;
    const made = await api.createCustomChannelReward!({
      title,
      prompt: `Redeem to find out your place. Only the first ${settings.places} viewers each stream get one.`,
      cost: settings.cost,
      backgroundColor: "#9146FF",
      isEnabled: true,
      isPaused: false,
      isUserInputRequired: false,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: settings.places },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
      globalCooldownSetting: { isEnabled: false, globalCooldownSeconds: 0 },
    });
    if (!made) this.log("warn", `Placement rewards: Twitch did not create "${title}".`);
    return made ?? undefined;
  }

  // @spec LBR-013
  private async change(api: RewardsApi, reward: Reward): Promise<boolean> {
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

// @spec LBR-009, LBR-015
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
