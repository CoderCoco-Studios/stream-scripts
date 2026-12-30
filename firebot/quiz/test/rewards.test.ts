import { describe, expect, it, vi } from "vitest";
import type { RewardSetting } from "../src/model";
import {
  pauseRewards,
  removeReward,
  syncRewards,
  type CustomReward,
  type RewardsApi,
} from "../src/rewards";

function api(overrides: Partial<RewardsApi> = {}) {
  const created: CustomReward[] = [];
  const updated: CustomReward[] = [];
  const deleted: string[] = [];
  const full: RewardsApi = {
    createCustomChannelReward: async (reward) => {
      created.push(reward);
      return { ...reward, id: `new-${created.length}` };
    },
    updateCustomChannelReward: async (reward) => {
      updated.push(reward);
      return true;
    },
    deleteCustomChannelReward: async (id) => {
      deleted.push(id);
      return true;
    },
    ...overrides,
  };
  return {
    full,
    created,
    updated,
    deleted,
  };
}

describe("quiz rewards", () => {
  // @spec QZ-040
  it("creates a missing reward that asks for text, and keeps its ID", async () => {
    const { full, created } = api();
    const rewards: RewardSetting[] = [
      {
        key: "k",
        name: "Quiz",
        cost: 500,
        stars: 1,
      },
    ];
    expect(await syncRewards(full, rewards, vi.fn())).toBe(true);
    expect(created[0]).toMatchObject({
      title: "Quiz",
      cost: 500,
      isUserInputRequired: true,
    });
    expect(rewards[0].id).toBe("new-1");
  });

  // @spec QZ-041, QZ-045
  it("updates a reward it has made, which also unpauses it", async () => {
    const { full, created, updated } = api();
    const rewards: RewardSetting[] = [
      {
        key: "k",
        id: "r1",
        name: "Quiz+",
        cost: 900,
        stars: 2,
      },
    ];
    expect(await syncRewards(full, rewards, vi.fn())).toBe(false);
    expect(created).toHaveLength(0);
    expect(updated[0]).toMatchObject({
      id: "r1",
      title: "Quiz+",
      cost: 900,
      isPaused: false,
    });
  });

  it("creates a reward again when Twitch no longer has it", async () => {
    const { full, created } = api({
      updateCustomChannelReward: async () => false,
    });
    const rewards: RewardSetting[] = [
      {
        key: "k",
        id: "gone",
        name: "Quiz",
        cost: 500,
        stars: 1,
      },
    ];
    await syncRewards(full, rewards, vi.fn());
    expect(created).toHaveLength(1);
    expect(rewards[0].id).toBe("new-1");
  });

  // @spec QZ-042, QZ-043
  it("deletes only a reward it holds an ID for", async () => {
    const { full, deleted } = api();
    expect(await removeReward(full, { id: "r1" }, vi.fn())).toBe(true);
    expect(await removeReward(full, {}, vi.fn())).toBe(true);
    expect(deleted).toEqual(["r1"]);
    const refused = api({ deleteCustomChannelReward: async () => false });
    expect(await removeReward(refused.full, { id: "r2" }, vi.fn())).toBe(false);
  });

  // @spec QZ-044, QZ-045
  it("keeps the rewards paused when synced while a round is open", async () => {
    const { full, updated } = api();
    await syncRewards(
      full,
      [
        {
          key: "k",
          id: "r1",
          name: "Quiz",
          cost: 500,
          stars: 1,
        },
      ],
      vi.fn(),
      true,
    );
    expect(updated[0]).toMatchObject({ isPaused: true });
  });

  // @spec QZ-044
  it("pauses and unpauses every reward it made", async () => {
    const { full, updated } = api();
    pauseRewards(
      full,
      [
        {
          key: "a",
          id: "a",
          name: "A",
          cost: 1,
          stars: 1,
        },
        {
          key: "b",
          name: "B",
          cost: 1,
          stars: 1,
        },
      ],
      true,
      vi.fn(),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updated.map(({ id, isPaused }) => [id, isPaused])).toEqual([
      ["a", true],
    ]);
  });

  // @spec QZ-045
  it("applies a pause after an earlier, slower sync, so the sync cannot unpause the rewards afterwards", async () => {
    const applied: boolean[] = [];
    let slow = true;
    const { full } = api({
      updateCustomChannelReward: async (reward) => {
        if (slow) {
          slow = false;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        applied.push(reward.isPaused);
        return true;
      },
    });
    const rewards: RewardSetting[] = [
      {
        key: "a",
        id: "a",
        name: "A",
        cost: 1,
        stars: 1,
      },
    ];
    const sync = syncRewards(full, rewards, vi.fn(), false);
    pauseRewards(full, rewards, true, vi.fn());
    await sync;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(applied).toEqual([false, true]);
  });

  // @spec QZ-042, QZ-045
  it("deletes a reward only after a sync already updating it, and the sync does not make it again", async () => {
    const events: string[] = [];
    const { full } = api({
      updateCustomChannelReward: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        events.push("update");
        return false;
      },
      createCustomChannelReward: async (reward) => (
        events.push("create"),
        { ...reward, id: "again" }
      ),
      deleteCustomChannelReward: async (id) => (
        events.push(`delete ${id}`),
        true
      ),
    });
    const rewards: RewardSetting[] = [
      {
        key: "a",
        id: "a",
        name: "A",
        cost: 1,
        stars: 1,
      },
    ];
    const sync = syncRewards(full, rewards, vi.fn(), false);
    await new Promise((resolve) => setTimeout(resolve, 10)); // the sync is now waiting on Twitch
    const removal = removeReward(full, rewards[0], vi.fn());
    rewards.splice(0, 1);
    await Promise.all([sync, removal]);
    expect(events).toEqual(["update", "delete a"]);
  });

  // @spec QZ-044, QZ-045
  it("pauses a reward that a sync ahead of it in the queue has just created", async () => {
    const { full, updated } = api();
    const rewards: RewardSetting[] = [
      {
        key: "a",
        name: "A",
        cost: 1,
        stars: 1,
      },
    ];
    const sync = syncRewards(full, rewards, vi.fn(), false);
    pauseRewards(full, rewards, true, vi.fn());
    await sync;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updated.map(({ id, isPaused }) => [id, isPaused])).toEqual([
      ["new-1", true],
    ]);
  });

  // @spec QZ-046
  it("logs a refusal and carries on", async () => {
    const log = vi.fn();
    const { full } = api({
      createCustomChannelReward: async () => {
        throw new Error("no");
      },
    });
    await syncRewards(
      full,
      [
        {
          key: "k",
          name: "Quiz",
          cost: 500,
          stars: 1,
        },
      ],
      log,
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).not.toMatch(/\d{6,}/);
  });
});
