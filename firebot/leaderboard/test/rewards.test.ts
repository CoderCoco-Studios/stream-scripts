// Placement rewards: the leaderboard service makes the one First? reward, shows it while the
// stream is live and hides it otherwise.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recognisedTitle, startPlacementRewards } from "../src/rewards";

interface FakeReward {
  id: string;
  title: string;
  cost: number;
  isEnabled: boolean;
  isPaused: boolean;
  isInStock: boolean;
  shouldRedemptionsSkipRequestQueue: boolean;
  maxPerStreamSetting: { isEnabled: boolean; maxPerStream: number };
  maxPerUserPerStreamSetting?: {
    isEnabled: boolean;
    maxPerUserPerStream: number;
  };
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
let gate: Promise<void> | undefined;

const settings = (value: unknown) =>
  fs.writeFileSync(
    path.join(dir, "placement-rewards.json"),
    JSON.stringify(value),
  );
const on = (extra: Record<string, unknown> = {}) =>
  settings({ enabled: true, ...extra });
const reward = () => rewards.find((candidate) => candidate.title === "First?")!;
const modules = () => ({
  logger: { info: vi.fn(), warn, error: vi.fn() },
  eventManager: {
    on: (name: string, callback: (event: unknown) => void) =>
      name === "event-triggered" && listeners.push(callback),
  },
  twitchApi: {
    streams: {
      getStreamersCurrentStream: async () => {
        await gate;
        if (live === "unknown") {
          throw new Error("offline api");
        }
        return live ? { startDate: new Date() } : null;
      },
    },
    channelRewards: {
      getCustomChannelRewards: list,
      createCustomChannelReward: create,
      updateCustomChannelReward: update,
    },
  },
});

const start = (retryMs = 0) => startPlacementRewards(modules(), dir, retryMs)!;
const emit = (id: string, meta: Record<string, unknown> = {}) =>
  listeners.forEach((listener) =>
    listener({ event: { id }, source: { id: "twitch" }, meta }),
  );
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
  gate = undefined;
  warn = vi.fn();
  list = vi.fn(async (onlyManageable?: boolean) =>
    rewards
      .filter((reward) => !onlyManageable || manageable.has(reward.id))
      .map((reward) => ({ ...reward })),
  );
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
    Object.assign(stored, reward);
    updates.push({ ...reward });
    return true;
  });
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("settings", () => {
  // @spec LBR-002
  it.each([
    ["no settings file", () => undefined],
    ["enabled left out", () => settings({ title: "A" })],
    ["enabled false", () => settings({ enabled: false })],
    ["enabled not true", () => settings({ enabled: "yes" })],
    [
      "a file that is not JSON",
      () =>
        fs.writeFileSync(path.join(dir, "placement-rewards.json"), "{ nope"),
    ],
  ])("makes no reward call with %s", async (_name, arrange) => {
    arrange();
    live = true;
    const service = start();
    emit("stream-online");
    await service.idle();
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-001, LBR-003
  it("uses the configured title, cost and places", async () => {
    on({ title: "Early bird", cost: 300, places: 5 });
    live = true;
    const service = start();
    await service.idle();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      title: "Early bird",
      cost: 300,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 5 },
    });
  });

  // @spec LBR-003
  it.each([
    ["a missing title", { title: undefined }],
    ["a blank title", { title: "  " }],
    ["a cost that is not a whole number", { cost: 1.5 }],
    ["a cost that is not positive", { cost: 0 }],
    ["places below one", { places: 0 }],
    ["places above 1000", { places: 1001 }],
    ["places that are not a whole number", { places: "ten" }],
  ])("falls back to the defaults with %s", async (_name, extra) => {
    on(extra);
    live = true;
    const service = start();
    await service.idle();
    expect(created[0]).toMatchObject({
      title: "First?",
      cost: 100,
      maxPerStreamSetting: { maxPerStream: 10 },
    });
  });

  // @spec LBR-004
  it("reads the settings again at each stream event", async () => {
    on({ places: 10 });
    live = true;
    const service = start();
    await service.idle();
    on({ places: 3 });
    emit("stream-online");
    await service.idle();
    expect(reward().maxPerStreamSetting.maxPerStream).toBe(3);
  });
});

describe("the reward", () => {
  // @spec LBR-005, LBR-006
  it("creates the reward once, with its limits and a skipped queue", async () => {
    on();
    live = true;
    const service = start();
    emit("stream-online");
    await service.idle();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      title: "First?",
      cost: 100,
      isEnabled: true,
      isPaused: false,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    });
  });

  // @spec LBR-005
  it("creates nothing while the stream is not live", async () => {
    on();
    const service = start();
    await service.idle();
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-005
  it("finds the reward by its title ignoring case", async () => {
    on();
    live = true;
    rewards.push({
      id: "mine",
      title: "first?",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    });
    manageable.add("mine");
    const service = start();
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(rewards[0]!.isEnabled).toBe(true);
  });

  // @spec LBR-007
  it("leaves a reward Firebot cannot change alone and logs its title", async () => {
    on();
    live = true;
    rewards.push({
      id: "hand",
      title: "First?",
      cost: 100,
      isEnabled: true,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: false, maxPerStream: 0 },
    });
    const service = start();
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(" ")).toContain("First?");
  });

  // @spec LBR-008
  it("sets the limits when the reward's limits are not the places and one per viewer", async () => {
    on({ places: 8 });
    live = true;
    rewards.push({
      id: "mine",
      title: "First?",
      cost: 100,
      isEnabled: true,
      isPaused: true,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 1 },
      maxPerUserPerStreamSetting: { isEnabled: false, maxPerUserPerStream: 0 },
    });
    manageable.add("mine");
    const service = start();
    await service.idle();
    expect(rewards[0]).toMatchObject({
      isPaused: false,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 8 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    });
  });

  // @spec LBR-008
  it("changes nothing when the reward is already right", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    emit("stream-online");
    await service.idle();
    expect(update).not.toHaveBeenCalled();
  });
});

describe("when it acts", () => {
  // @spec LBR-009
  it("enables the reward when Firebot starts while the stream is live", async () => {
    on();
    live = true;
    rewards.push({
      id: "mine",
      title: "First?",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    });
    manageable.add("mine");
    const service = start();
    await service.idle();
    expect(rewards[0]!.isEnabled).toBe(true);
  });

  // @spec LBR-009, LBR-011
  it("disables the reward when Firebot starts and the stream is not live", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    live = false;
    const again = start();
    await again.idle();
    expect(reward().isEnabled).toBe(false);
  });

  // @spec LBR-010, LBR-011
  it("enables the reward when the stream goes online and disables it when it goes offline", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    emit("stream-offline");
    await service.idle();
    expect(reward().isEnabled).toBe(false);
    emit("stream-online");
    await service.idle();
    expect(reward().isEnabled).toBe(true);
  });

  // @spec LBR-012
  it("never pauses the reward and ignores redemptions and other events", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    const before = update.mock.calls.length;
    emit("channel-reward-redemption", { rewardId: reward().id });
    emit("chat-message");
    await service.idle();
    expect(update.mock.calls.length).toBe(before);
    expect(updates.every((change) => change.isPaused === false)).toBe(true);
  });

  // @spec LBR-012
  it("ignores events from other sources", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    listeners.forEach((listener) =>
      listener({ event: { id: "stream-offline" }, source: { id: "firebot" } }),
    );
    await service.idle();
    expect(reward().isEnabled).toBe(true);
  });
});

describe("failures", () => {
  const existing = () => {
    rewards.push({
      id: "mine",
      title: "First?",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
    });
    manageable.add("mine");
  };

  // @spec LBR-013
  it("tries a refused change up to three times and then logs it", async () => {
    on();
    live = true;
    existing();
    failUpdates = 10;
    const service = start();
    await service.idle();
    expect(update).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls.flat().join(" ")).toContain("First?");
  });

  // @spec LBR-013
  it("succeeds when a later try is accepted", async () => {
    on();
    live = true;
    existing();
    failUpdates = 2;
    const service = start();
    await service.idle();
    expect(rewards[0]!.isEnabled).toBe(true);
  });

  // @spec LBR-013, LBR-015
  it("survives Twitch throwing and keeps handling events", async () => {
    on();
    live = true;
    existing();
    update
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new Error("boom"));
    const service = start();
    await service.idle();
    emit("stream-online");
    await service.idle();
    expect(rewards[0]!.isEnabled).toBe(true);
  });

  // @spec LBR-014
  it("changes nothing when it cannot tell whether the stream is live", async () => {
    on();
    live = "unknown";
    existing();
    const service = start();
    await service.idle();
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-015
  it("does not start without the Twitch rewards API", () => {
    expect(
      startPlacementRewards(
        { eventManager: { on: () => undefined }, twitchApi: {} },
        dir,
        0,
      ),
    ).toBeUndefined();
  });
});

describe("after the settings are saved", () => {
  const mine = (extra: Partial<FakeReward> = {}) => {
    rewards.push({
      id: "mine",
      title: "First?",
      cost: 100,
      isEnabled: true,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
      maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
      ...extra,
    });
    manageable.add("mine");
  };

  // @spec LBR-025
  it("applies a new cost and number of places while live, without a stream event", async () => {
    on();
    live = true;
    mine();
    const service = start();
    await service.idle();
    on({ cost: 400, places: 3 });
    service.saved("First?");
    await service.idle();
    expect(rewards[0]).toMatchObject({
      cost: 400,
      maxPerStreamSetting: { maxPerStream: 3 },
    });
  });

  // @spec LBR-026
  it("disables the reward when saved switched off, and creates nothing", async () => {
    settings({ enabled: false });
    live = true;
    mine();
    const service = start();
    service.saved("First?");
    await service.idle();
    expect(rewards[0]!.isEnabled).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-026
  it("creates nothing when saved switched off and there is no reward", async () => {
    settings({ enabled: false });
    live = true;
    const service = start();
    service.saved("First?");
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-027
  it("renames the reward it made when the title is saved, and makes no second one", async () => {
    on();
    live = true;
    mine();
    const service = start();
    await service.idle();
    on({ title: "Early bird" });
    service.saved("First?");
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(rewards).toHaveLength(1);
    expect(rewards[0]!.title).toBe("Early bird");
  });

  // @spec LBR-025
  it("keeps a reward disabled when saved switched on while the stream is offline", async () => {
    on();
    live = false;
    mine({ isEnabled: false });
    const service = start();
    service.saved("First?");
    await service.idle();
    expect(rewards[0]!.isEnabled).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-014
  it("changes nothing after a save when it cannot tell whether the stream is live", async () => {
    on();
    live = "unknown";
    mine({ isEnabled: false });
    const service = start();
    service.saved("First?");
    await service.idle();
    expect(update).not.toHaveBeenCalled();
  });

  // @spec LBR-027
  it("renames the one reward when a save is made while an earlier one is still being applied", async () => {
    on();
    live = true;
    mine();
    const service = start();
    await service.idle();
    let release!: () => void;
    gate = new Promise<void>((resolve) => (release = resolve));
    on({ title: "Early bird" });
    service.saved("First?");
    on({ title: "Front row" });
    service.saved("Early bird");
    await new Promise((resolve) => setTimeout(resolve, 10));
    on({ title: "Back row" });
    service.saved("Front row");
    release();
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(rewards).toHaveLength(1);
    expect(rewards[0]!.title).toBe("Back row");
  });

  // @spec LBR-027
  it("keeps the reward it made, with its title, when a live save names a title another reward has", async () => {
    on();
    live = true;
    mine();
    rewards.push({
      id: "other",
      title: "Early bird",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
    });
    manageable.add("other");
    const service = start();
    await service.idle();
    on({ title: "Early bird" });
    service.saved("First?");
    await service.idle();
    expect(rewards.find((r) => r.id === "mine")).toMatchObject({
      title: "First?",
      isEnabled: true,
    });
    expect(rewards.find((r) => r.id === "other")!.isEnabled).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  // @spec LBR-029
  it("records the title the reward keeps when another reward has the saved title, and logs it", async () => {
    on();
    live = true;
    mine();
    rewards.push({
      id: "other",
      title: "Early bird",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
    });
    manageable.add("other");
    const service = start();
    await service.idle();
    expect(recognisedTitle(dir)).toBe("First?");
    on({ title: "Early bird" });
    service.saved("First?");
    await service.idle();
    expect(recognisedTitle(dir)).toBe("First?");
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('titled "First?", not the saved title'),
    );
  });

  // @spec LBR-029
  it("records the new title after a rename, and uses the saved title until one is recorded", async () => {
    on({ title: "Saved only" });
    expect(recognisedTitle(dir)).toBe("Saved only");
    on();
    live = true;
    mine();
    const service = start();
    await service.idle();
    on({ title: "Early bird" });
    service.saved("First?");
    await service.idle();
    expect(recognisedTitle(dir)).toBe("Early bird");
  });

  // @spec LBR-027
  it("renames the reward while it is switched off, so switching it on later makes no second one", async () => {
    on();
    live = true;
    mine();
    const service = start();
    await service.idle();
    on({ title: "Early bird", enabled: false });
    service.saved("First?");
    await service.idle();
    expect(rewards[0]).toMatchObject({ title: "Early bird", isEnabled: false });
    on({ title: "Early bird" });
    service.saved("Early bird");
    await service.idle();
    expect(create).not.toHaveBeenCalled();
    expect(rewards).toHaveLength(1);
    expect(rewards[0]).toMatchObject({ title: "Early bird", isEnabled: true });
  });

  // @spec LBR-026
  it("switches off the reward it made when the new title is one another reward already has", async () => {
    settings({ enabled: false, title: "Early bird" });
    live = true;
    mine();
    rewards.push({
      id: "other",
      title: "Early bird",
      cost: 100,
      isEnabled: true,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
    });
    manageable.add("other");
    const service = start();
    service.saved("First?");
    await service.idle();
    expect(rewards.find((r) => r.id === "mine")).toMatchObject({
      title: "First?",
      isEnabled: false,
    });
    expect(rewards.find((r) => r.id === "other")!.isEnabled).toBe(true);
  });
});

describe("showing the reward while offline", () => {
  // @spec PRC-049
  it("PRC-049: shows the reward while the stream is offline, creating it when missing", async () => {
    on({ places: 5 });
    live = false;
    const service = start();
    await service.idle();
    expect(created).toHaveLength(0);
    service.preview(true);
    await service.idle();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      isEnabled: true,
      maxPerStreamSetting: { isEnabled: true, maxPerStream: 5 },
    });
  });

  // @spec PRC-049
  it("PRC-049: shows an existing hidden reward without asking whether the stream is live", async () => {
    on();
    live = "unknown";
    rewards.push({
      id: "mine",
      title: "First?",
      cost: 100,
      isEnabled: false,
      isPaused: false,
      isInStock: true,
      shouldRedemptionsSkipRequestQueue: true,
      maxPerStreamSetting: { isEnabled: false, maxPerStream: 0 },
    });
    manageable.add("mine");
    const service = start();
    await service.idle();
    service.preview(true);
    await service.idle();
    expect(reward().isEnabled).toBe(true);
  });

  // @spec PRC-050
  it("PRC-050: hides the reward and creates nothing", async () => {
    on();
    live = true;
    const service = start();
    await service.idle();
    expect(reward().isEnabled).toBe(true);
    service.preview(false);
    await service.idle();
    expect(reward().isEnabled).toBe(false);
    expect(created).toHaveLength(1);
  });

  // @spec PRC-053
  it("PRC-053: the next Stream Offline event hides a reward that was shown offline", async () => {
    on();
    live = false;
    const service = start();
    service.preview(true);
    await service.idle();
    expect(reward().isEnabled).toBe(true);
    emit("stream-offline");
    await service.idle();
    expect(reward().isEnabled).toBe(false);
    live = true;
    emit("stream-online");
    await service.idle();
    expect(reward().isEnabled).toBe(true);
  });
});
