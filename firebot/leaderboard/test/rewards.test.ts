// Placement rewards: the leaderboard service makes the first, second and third place rewards and
// opens one place at a time.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPlacementRewards } from "../src/rewards";

interface FakeReward {
  id: string;
  title: string;
  cost: number;
  isEnabled: boolean;
  isPaused: boolean;
  isInStock: boolean;
  shouldRedemptionsSkipRequestQueue: boolean;
  maxPerStreamSetting: { isEnabled: boolean; maxPerStream: number };
}

let dir: string;
let rewards: FakeReward[];
let manageable: Set<string>;
let live: boolean | "unknown";
let failUpdates: number;
let listeners: ((event: unknown) => void)[];
let created: FakeReward[];
let updates: FakeReward[];
let list: ReturnType<typeof vi.fn>;
let create: ReturnType<typeof vi.fn>;
let update: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.fn>;
let nextId: number;

const settings = (value: unknown) => fs.writeFileSync(path.join(dir, "placement-rewards.json"), JSON.stringify(value));
const on = (extra: Record<string, unknown> = {}) => settings({ enabled: true, ...extra });
const byTitle = (title: string) => rewards.find((reward) => reward.title === title)!;
// Open is enabled and not paused; paused is enabled and paused.
const state = (title: string) => {
  const reward = byTitle(title);
  if (!reward.isEnabled) return "disabled";
  return reward.isPaused ? "paused" : "open";
};
const states = () => ["First", "Second", "Third"].map(state);

const modules = () => ({
  logger: { info: vi.fn(), warn, error: vi.fn() },
  eventManager: { on: (name: string, callback: (event: unknown) => void) => name === "event-triggered" && listeners.push(callback) },
  twitchApi: {
    streams: {
      getStreamersCurrentStream: async () => {
        if (live === "unknown") throw new Error("offline api");
        return live ? { startDate: new Date() } : null;
      },
    },
    channelRewards: { getCustomChannelRewards: list, createCustomChannelReward: create, updateCustomChannelReward: update },
  },
});

const start = (retryMs = 0) => startPlacementRewards(modules(), dir, retryMs)!;
const emit = (id: string, meta: Record<string, unknown> = {}) =>
  listeners.forEach((listener) => listener({ event: { id }, source: { id: "twitch" }, meta }));
// A viewer redeems a place: Twitch marks it out of stock, then Firebot raises the event.
const redeem = (title: string, outOfStockYet = true) => {
  const reward = byTitle(title);
  if (outOfStockYet) reward.isInStock = false;
  emit("channel-reward-redemption", { rewardId: reward.id, rewardName: title });
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rewards-"));
  rewards = [];
  manageable = new Set();
  live = false;
  failUpdates = 0;
  listeners = [];
  created = [];
  updates = [];
  nextId = 0;
  warn = vi.fn();
  list = vi.fn(async (onlyManageable?: boolean) => rewards.filter((reward) => !onlyManageable || manageable.has(reward.id)).map((reward) => ({ ...reward })));
  create = vi.fn(async (reward: Omit<FakeReward, "id">) => {
    const made = { ...reward, id: `reward-${(nextId += 1)}`, isInStock: true };
    rewards.push(made);
    manageable.add(made.id);
    created.push({ ...made });
    return { ...made };
  });
  update = vi.fn(async (reward: FakeReward) => {
    if (failUpdates > 0) {
      failUpdates -= 1;
      return false;
    }
    const stored = rewards.find((candidate) => candidate.id === reward.id)!;
    stored.isEnabled = reward.isEnabled;
    stored.isPaused = reward.isPaused;
    updates.push({ ...reward });
    return true;
  });
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("settings", () => {
  // @spec LBR-002
  it.each([
    ["no settings file", () => undefined],
    ["enabled left out", () => settings({ titles: ["A", "B", "C"] })],
    ["enabled false", () => settings({ enabled: false })],
    ["enabled not true", () => settings({ enabled: "yes" })],
    ["a file that is not JSON", () => fs.writeFileSync(path.join(dir, "placement-rewards.json"), "{ nope")],
  ])("makes no reward call with %s", async (_name, arrange) => {
    arrange();
    live = true;
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-001, LBR-003
  it("uses the configured titles and costs", async () => {
    on({ titles: ["Gold", "Silver", "Bronze"], costs: [300, 200, 100] });
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(created.map((reward) => [reward.title, reward.cost])).toEqual([["Gold", 300], ["Silver", 200], ["Bronze", 100]]);
  });

  // @spec LBR-003
  it.each([
    ["titles missing", {}],
    ["titles not three strings", { titles: ["A", "B"] }],
    ["a blank title", { titles: ["A", " ", "C"] }],
    ["costs not positive whole numbers", { costs: [0, -5, 1.5] }],
    ["costs not three numbers", { costs: "lots" }],
  ])("falls back to the defaults with %s", async (_name, extra) => {
    on(extra);
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(created.map((reward) => [reward.title, reward.cost])).toEqual([["First", 100], ["Second", 100], ["Third", 100]]);
  });

  // @spec LBR-004
  it("reads the settings again at each stream", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(created).toHaveLength(3);
    settings({ enabled: false });
    list.mockClear();
    emit("stream-online");
    await rewardsService.idle();
    expect(list).not.toHaveBeenCalled();
  });
});

describe("creating the rewards", () => {
  // @spec LBR-005, LBR-006
  it("creates each missing reward once with a limit of one per stream that skips the queue", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(created.map((reward) => reward.title)).toEqual(["First", "Second", "Third"]);
    for (const reward of created) {
      expect(reward.maxPerStreamSetting).toEqual({ isEnabled: true, maxPerStream: 1 });
      expect(reward.shouldRedemptionsSkipRequestQueue).toBe(true);
    }
    emit("stream-online");
    await rewardsService.idle();
    expect(created).toHaveLength(3);
  });

  // @spec LBR-005
  it("keeps a reward it can change and creates only the one that is missing", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    rewards = rewards.filter((reward) => reward.title !== "Second");
    emit("stream-online");
    await rewardsService.idle();
    expect(created.map((reward) => reward.title)).toEqual(["First", "Second", "Third", "Second"]);
  });

  // @spec LBR-007
  it("leaves a reward Firebot cannot change alone and logs its title", async () => {
    on();
    rewards.push({
      id: "by-hand",
      title: "Second",
      cost: 50,
      isEnabled: true,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: false,
      maxPerStreamSetting: { isEnabled: false, maxPerStream: 0 },
    });
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(created.map((reward) => reward.title)).toEqual(["First", "Third"]);
    expect(updates.some((reward) => reward.id === "by-hand")).toBe(false);
    expect(warn.mock.calls.flat().join(" ")).toContain("Second");
  });
});

describe("which place is open", () => {
  // @spec LBR-014, LBR-008, LBR-009
  it("opens First and pauses the others when the stream goes online", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "paused", "paused"]);
  });

  // @spec LBR-015, LBR-008, LBR-009
  it("opens the next place as each is redeemed", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "paused"]);
    redeem("Second");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "open"]);
    expect(byTitle("Third").isPaused).toBe(false);
  });

  // @spec LBR-015
  it("counts the redeemed reward even when Twitch does not yet report it out of stock", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First", false);
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "paused"]);
  });

  // @spec LBR-010
  it("leaves all three enabled and unpaused once every place is redeemed", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First");
    redeem("Second");
    redeem("Third");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "open"]);
  });

  // @spec LBR-015, LBR-008
  it("never opens a place after one that is still in stock", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    // Second is redeemed while First is still in stock, which Twitch should not allow.
    redeem("Second");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "paused", "paused"]);
  });

  // @spec LBR-017
  it("does nothing for the redemption of another reward", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    list.mockClear();
    update.mockClear();
    emit("channel-reward-redemption", { rewardId: "something-else" });
    await rewardsService.idle();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-017
  it("ignores events that are not redemptions or have no reward", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    update.mockClear();
    emit("chat-message", { rewardId: byTitle("First").id });
    emit("channel-reward-redemption", {});
    await rewardsService.idle();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-011, LBR-016
  it("disables all three when the stream goes offline", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First");
    await rewardsService.idle();
    emit("stream-offline");
    await rewardsService.idle();
    expect(states()).toEqual(["disabled", "disabled", "disabled"]);
  });
});

describe("when it acts", () => {
  // @spec LBR-013, LBR-012
  it("opens the right place when Firebot starts in the middle of a stream", async () => {
    on();
    live = true;
    const first = start();
    await first.idle();
    redeem("First");
    await first.idle();
    expect(states()).toEqual(["open", "open", "paused"]);
    // Firebot restarts: a new service reads the same Twitch state.
    listeners = [];
    const second = start();
    await second.idle();
    expect(states()).toEqual(["open", "open", "paused"]);
  });

  // @spec LBR-013, LBR-011
  it("disables the rewards when Firebot starts and the stream is not live", async () => {
    on();
    live = true;
    const first = start();
    await first.idle();
    live = false;
    listeners = [];
    const second = start();
    await second.idle();
    expect(states()).toEqual(["disabled", "disabled", "disabled"]);
  });

  // @spec LBR-013
  it("creates nothing at start while offline and no rewards exist", async () => {
    on();
    const rewardsService = start();
    await rewardsService.idle();
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-014, LBR-012
  it("opens First again at the next stream", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First");
    emit("stream-offline");
    await rewardsService.idle();
    // Twitch resets the limit when a new stream starts.
    rewards.forEach((reward) => (reward.isInStock = true));
    emit("stream-online");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "paused", "paused"]);
  });

  // @spec LBR-015
  it("handles two redemptions raised together one after the other", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    redeem("First");
    redeem("Second");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "open"]);
  });
});

describe("failures", () => {
  // @spec LBR-018
  it("tries a refused change up to three times and then logs it", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    update.mockClear();
    failUpdates = 100;
    redeem("First");
    await rewardsService.idle();
    // Second is the only place that needed opening: three tries, no more.
    expect(update).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalled();
    expect(states()).toEqual(["open", "paused", "paused"]);
  });

  // @spec LBR-018
  it("succeeds when a later try is accepted", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    failUpdates = 2;
    redeem("First");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "open", "paused"]);
  });

  // @spec LBR-018
  it("does not open a later place when an earlier one cannot be opened", async () => {
    on();
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    emit("stream-offline");
    await rewardsService.idle();
    failUpdates = 3;
    emit("stream-online");
    await rewardsService.idle();
    expect(states()).toEqual(["disabled", "disabled", "disabled"]);
  });

  // @spec LBR-019
  it("changes nothing when it cannot tell whether the stream is live", async () => {
    on();
    live = "unknown";
    const rewardsService = start();
    await rewardsService.idle();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-020
  it("survives Twitch throwing and keeps handling events", async () => {
    on();
    list.mockRejectedValueOnce(new Error("network down"));
    const rewardsService = start();
    emit("stream-online");
    await rewardsService.idle();
    emit("stream-online");
    await rewardsService.idle();
    expect(states()).toEqual(["open", "paused", "paused"]);
    expect(warn).toHaveBeenCalled();
  });

  // @spec LBR-020
  it("does nothing when Firebot gives it no Twitch API or event manager", () => {
    on();
    expect(startPlacementRewards(undefined, dir, 0)).toBeUndefined();
    expect(startPlacementRewards({ logger: { warn } }, dir, 0)).toBeUndefined();
  });
});
