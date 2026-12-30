// Placement rewards: the leaderboard service creates the single First? channel point reward, shows
// it while the stream is live and hides it otherwise. Twitch's own limits close it after the last
// place and refuse a second redemption by the same viewer.
import * as fs from "node:fs";
import * as path from "node:path";
import { logFor } from "../../../shared/log";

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
  maxPerUserPerStreamSetting?: {
    isEnabled: boolean;
    maxPerUserPerStream: number;
  };
  globalCooldownSetting?: { isEnabled: boolean; globalCooldownSeconds: number };
}

export interface RewardModules {
  logger?: Logger;
  eventManager?: {
    on?: (name: string, callback: (event: TriggeredEvent) => void) => unknown;
  };
  twitchApi?: {
    streams?: { getStreamersCurrentStream?: () => Promise<unknown | null> };
    channelRewards?: {
      getCustomChannelRewards?: (
        onlyManageable?: boolean,
      ) => Promise<Reward[] | null>;
      createCustomChannelReward?: (
        reward: Omit<Reward, "id">,
      ) => Promise<Reward | null>;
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

export interface Settings {
  enabled: boolean;
  title: string;
  cost: number;
  places: number;
}

// @spec LBR-001, LBR-002, LBR-003, LBR-004
export function readSettings(
  dir: string,
  problem?: (message: string) => void,
): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, SETTINGS_FILE), "utf8"));
  } catch (error) {
    // A file that is not there is the normal case; one that is there but unreadable is not.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      problem?.(
        `${SETTINGS_FILE} could not be read, so placement rewards stay off.`,
      );
    }
    return {
      enabled: false,
      title: DEFAULT_TITLE,
      cost: DEFAULT_COST,
      places: DEFAULT_PLACES,
    };
  }
  const file = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const { title, cost, places } = file;
  return {
    enabled: file.enabled === true,
    title:
      typeof title === "string" && title.trim() !== ""
        ? title.trim()
        : DEFAULT_TITLE,
    cost:
      Number.isInteger(cost) && (cost as number) > 0
        ? (cost as number)
        : DEFAULT_COST,
    places:
      Number.isInteger(places) &&
      (places as number) >= 1 &&
      (places as number) <= MAX_PLACES
        ? (places as number)
        : DEFAULT_PLACES,
  };
}

export const MAX_TITLE = 45;
const MAX_COST = 100_000_000;

// What a person may save: a value that is wrong is named, and nothing is written.
// @spec LBR-022
export function checkSettings(
  form: Record<string, string>,
): { settings: Settings } | { error: string } {
  const whole = (value: string | undefined) =>
    value !== undefined && /^\d+$/.test(value.trim())
      ? Number(value.trim())
      : NaN;
  const title = (form.title ?? "").trim();
  if (title === "" || title.length > MAX_TITLE) {
    return { error: `The title must be 1 to ${MAX_TITLE} characters.` };
  }
  const cost = whole(form.cost);
  if (!(cost >= 1 && cost <= MAX_COST)) {
    return { error: `The cost must be a whole number from 1 to ${MAX_COST}.` };
  }
  const places = whole(form.places);
  if (!(places >= 1 && places <= MAX_PLACES)) {
    return {
      error: `The places must be a whole number from 1 to ${MAX_PLACES}.`,
    };
  }
  const enabled = form.enabled === "on" || form.enabled === "true";
  return {
    settings: {
      enabled,
      title,
      cost,
      places,
    },
  };
}

// @spec LBR-023, LBR-024
export function writeSettings(dir: string, settings: Settings): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, SETTINGS_FILE);
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(settings, null, 2)}\n`);
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

// The title the managed reward has on Twitch, which the leaderboard script recognises redemptions by.
// It can differ from the saved title when another reward already uses that one.
// @spec LBR-029
export const MANAGED_FILE = "placement-reward.json";

export function writeManagedTitle(dir: string, title: string): boolean {
  try {
    const file = path.join(dir, MANAGED_FILE);
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify({ title })}\n`);
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

// The title the script recognises: the managed reward's, else the saved one.
// @spec LBR-029
export function recognisedTitle(dir: string): string {
  try {
    const recorded = fs.readFileSync(path.join(dir, MANAGED_FILE), "utf8");
    const { title } = JSON.parse(recorded) as { title?: unknown };
    if (typeof title === "string" && title.trim() !== "") {
      return title.trim();
    }
  } catch {
    // Not written yet: the saved title applies.
  }
  return readSettings(dir).title;
}

const sameTitle = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// A save carries the title the reward had before, so a rename finds it.
type Change =
  "online" | "offline" | "start" | { saved: string } | { preview: boolean };

type RewardsApi = NonNullable<
  NonNullable<RewardModules["twitchApi"]>["channelRewards"]
>;

export class PlacementRewards {
  private chain: Promise<void> = Promise.resolve();
  // The reward the service last found or made, followed by its id through renames.
  private known: { id: string } | undefined;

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
    if (event.source?.id !== undefined && event.source.id !== "twitch") {
      return;
    }
    const id = event.event?.id;
    if (id === "stream-online") {
      this.enqueue("online");
    } else if (id === "stream-offline") {
      this.enqueue("offline");
    }
  }

  enqueue(change: Change): void {
    // One change at a time, in the order asked for.
    this.chain = this.chain
      .then(() => this.apply(change))
      .catch((error) =>
        this.log("warn", `Placement rewards: ${String(error)}`),
      );
  }

  private log(level: "info" | "warn" | "error", message: string): void {
    logFor("placement", undefined, this.dir, this.modules.logger)[level](
      message,
    );
  }

  // Looks at the reward again after the settings were saved.
  // @spec LBR-025, LBR-026, LBR-027
  saved(previousTitle: string): void {
    this.enqueue({ saved: previousTitle });
  }

  // Shows or hides the reward whatever the stream's state, so it can be looked at while offline.
  // @spec PRC-049, PRC-050
  preview(show: boolean): void {
    this.enqueue({ preview: show });
  }

  // @spec LBR-009, LBR-015
  private async apply(change: Change): Promise<void> {
    const settings = readSettings(this.dir, (message) =>
      this.log("warn", `Placement rewards: ${message}`),
    );
    const previewing =
      typeof change === "object" && "preview" in change ? change : undefined;
    const saved =
      typeof change === "object" && "saved" in change ? change : undefined;
    if (!settings.enabled && !saved && !previewing) {
      return;
    }
    const api = this.modules.twitchApi!.channelRewards!;
    let live = previewing ? previewing.preview : change !== "offline";
    if ((change === "start" || saved) && settings.enabled) {
      try {
        live =
          !!(await this.modules.twitchApi!.streams!
            .getStreamersCurrentStream!());
      } catch (error) {
        // @spec LBR-014
        this.log(
          "warn",
          `Placement rewards: could not tell whether the stream is live (${String(error)}).`,
        );
        return;
      }
    }
    const showing = live && settings.enabled;
    const result = await this.find(api, settings, showing, saved?.saved);
    if (!result) {
      return;
    }
    const { reward: found, keepTitle } = result;
    this.known = { id: found.id };
    // @spec LBR-008, LBR-011, LBR-026
    const wanted: Reward = showing
      ? {
          ...found,
          title: keepTitle ? found.title : settings.title,
          cost: settings.cost,
          isEnabled: true,
          isPaused: false,
          maxPerStreamSetting: {
            isEnabled: true,
            maxPerStream: settings.places,
          },
          maxPerUserPerStreamSetting: {
            isEnabled: true,
            maxPerUserPerStream: 1,
          },
        }
      : {
          ...found,
          title: keepTitle ? found.title : settings.title,
          isEnabled: false,
        };
    const changed = JSON.stringify(wanted) !== JSON.stringify(found);
    if (!changed || (await this.change(api, wanted))) {
      this.recordTitle(wanted.title);
    }
  }

  // The reward, creating it while live; undefined when it is missing or Firebot cannot change it.
  // Null when Twitch could not be asked.
  // @spec LBR-005, LBR-006, LBR-007
  private async find(
    api: RewardsApi,
    settings: Settings,
    create: boolean,
    renamedFrom?: string,
  ): Promise<{ reward: Reward; keepTitle: boolean } | undefined | null> {
    const all = await api.getCustomChannelRewards!();
    const mine = await api.getCustomChannelRewards!(true);
    if (!all || !mine) {
      this.log(
        "warn",
        "Placement rewards: Twitch did not list the channel point rewards.",
      );
      return null;
    }
    const { title } = settings;
    const existing = all.find((reward) => sameTitle(reward.title, title));
    const changeable =
      existing && mine.find((reward) => reward.id === existing.id);
    // The reward the service made, followed by its id, or else by the title the streamer has just changed.
    const knownId = this.known?.id;
    const before =
      mine.find((reward) => reward.id === knownId) ??
      (renamedFrom && !sameTitle(renamedFrom, title)
        ? mine.find((reward) => sameTitle(reward.title, renamedFrom))
        : undefined);
    // The reward the service made stays the one it manages when the new title belongs to another reward
    // that Firebot can change, or when it is being switched off; it keeps its own title then.
    if (before && before.id !== existing?.id && (!create || changeable)) {
      if (existing) {
        this.log(
          "warn",
          `Placement rewards: "${title}" is taken by another reward, so "${before.title}" keeps its title.`,
        );
      }
      return { reward: before, keepTitle: !!existing };
    }
    if (existing && !changeable) {
      this.log(
        "warn",
        `Placement rewards: "${title}" was not made by Firebot, so it cannot be changed. Delete it on Twitch to let the service make it.`,
      );
      return undefined;
    }
    if (changeable) {
      return { reward: changeable, keepTitle: false };
    }
    if (before) {
      return { reward: before, keepTitle: false };
    }
    if (!create) {
      return undefined;
    }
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
    if (!made) {
      this.log("warn", `Placement rewards: Twitch did not create "${title}".`);
    }
    return made ? { reward: made, keepTitle: false } : undefined;
  }

  // @spec LBR-029
  private recordTitle(title: string): void {
    if (!writeManagedTitle(this.dir, title)) {
      this.log(
        "warn",
        "Placement rewards: the reward's title could not be recorded, so viewers are placed by the saved title.",
      );
    } else if (!sameTitle(title, readSettings(this.dir).title)) {
      this.log(
        "warn",
        `Placement rewards: the reward is titled "${title}", not the saved title, ` +
          "and redemptions are recognised by that.",
      );
    }
  }

  // @spec LBR-013
  private async change(api: RewardsApi, reward: Reward): Promise<boolean> {
    for (let attempt = 1; attempt <= TRIES; attempt += 1) {
      try {
        if (await api.updateCustomChannelReward!(reward)) {
          return true;
        }
      } catch {
        // Counted as a refused change.
      }
      if (attempt < TRIES) {
        await wait(this.retryMs);
      }
    }
    this.log(
      "warn",
      `Placement rewards: Twitch refused to change "${reward.title}" after ${TRIES} tries.`,
    );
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
  if (
    !modules ||
    !on ||
    !channelRewards?.getCustomChannelRewards ||
    !channelRewards.updateCustomChannelReward
  ) {
    return undefined;
  }
  const rewards = new PlacementRewards(modules, dir, retryMs);
  // @spec LOG-005
  const settings = readSettings(dir);
  logFor("placement", undefined, dir, modules.logger).info(
    `started; settings: enabled=${settings.enabled} title="${settings.title}" cost=${settings.cost} places=${settings.places}`,
  );
  modules.eventManager!.on!("event-triggered", (event) =>
    rewards.handle(event),
  );
  rewards.enqueue("start");
  return rewards;
}
