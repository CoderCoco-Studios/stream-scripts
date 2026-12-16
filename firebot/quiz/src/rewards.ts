// The channel point rewards the quiz creates, so that it can pause them while a round is open.
import type { RewardSetting } from "./model";

export interface CustomReward {
  id?: string;
  title: string;
  prompt: string;
  cost: number;
  isEnabled: boolean;
  isUserInputRequired: boolean;
  isPaused: boolean;
}

export interface RewardsApi {
  createCustomChannelReward(reward: CustomReward): Promise<CustomReward | null>;
  updateCustomChannelReward(reward: CustomReward): Promise<boolean>;
  deleteCustomChannelReward(id: string): Promise<boolean>;
}

type Log = (message: string) => void;

const asReward = ({ id, name, cost }: RewardSetting, isPaused: boolean): CustomReward => ({
  ...(id ? { id } : {}),
  title: name,
  prompt: "Type a trivia category",
  cost,
  isEnabled: true,
  isUserInputRequired: true,
  isPaused,
});

// Twitch applies updates in the order they arrive, so an older "unpause" must never land after a newer "pause". Every
// write to the rewards goes through one queue per API, in the order it was asked for.
const queues = new WeakMap<object, Promise<unknown>>();
function inOrder<T>(api: object, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(api) ?? Promise.resolve()).then(task, task);
  queues.set(api, run.catch(() => undefined));
  return run;
}

// Creates what is missing and updates the rest, which also frees any reward left paused unless a round is open. A reward
// deleted in Twitch is created again.
// @spec QZ-040, QZ-041, QZ-045, QZ-046
export function syncRewards(api: RewardsApi | undefined, rewards: RewardSetting[], log: Log, paused = false): Promise<boolean> {
  if (!api?.createCustomChannelReward) return Promise.resolve(false);
  return inOrder(api, () => syncAll(api, rewards, log, paused));
}

async function syncAll(api: RewardsApi, rewards: RewardSetting[], log: Log, paused: boolean): Promise<boolean> {
  let changed = false;
  for (const reward of rewards) {
    try {
      if (reward.id && (await api.updateCustomChannelReward(asReward(reward, paused)))) continue;
      const created = await api.createCustomChannelReward(asReward({ ...reward, id: undefined }, paused));
      if (created?.id) {
        reward.id = created.id;
        changed = true;
      } else {
        log(`Twitch refused to create the reward "${reward.name}".`);
      }
    } catch {
      log(`Twitch refused to create the reward "${reward.name}".`);
    }
  }
  return changed;
}

// @spec QZ-042, QZ-043
export async function removeReward(api: RewardsApi | undefined, id: string | undefined, log: Log): Promise<boolean> {
  if (!id) return true;
  try {
    if (api?.deleteCustomChannelReward && (await api.deleteCustomChannelReward(id))) return true;
  } catch {
    // reported below
  }
  log("Twitch refused to delete a quiz reward.");
  return false;
}

// @spec QZ-044, QZ-046
export function pauseRewards(api: RewardsApi | undefined, rewards: RewardSetting[], paused: boolean, log: Log): void {
  if (!api?.updateCustomChannelReward) return;
  // The rewards as they are now, so one that is added or removed while this waits is not touched.
  const wanted = rewards.filter(({ id }) => id).map((reward) => asReward(reward, paused));
  void inOrder(api, async () => {
    for (const reward of wanted) {
      try {
        if (!(await api.updateCustomChannelReward(reward))) log("Twitch refused to pause a quiz reward.");
      } catch {
        log("Twitch refused to pause a quiz reward.");
      }
    }
  });
}
