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

// Creates what is missing and updates the rest, which also frees any reward left paused unless a round is open. A reward
// deleted in Twitch is created again.
// @spec QZ-040, QZ-041, QZ-045, QZ-046
export async function syncRewards(
  api: RewardsApi | undefined,
  rewards: RewardSetting[],
  log: Log,
  paused = false,
): Promise<boolean> {
  if (!api?.createCustomChannelReward) return false;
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
  for (const reward of rewards) {
    if (!reward.id) continue;
    api.updateCustomChannelReward(asReward(reward, paused)).then(
      (ok) => ok || log("Twitch refused to pause a quiz reward."),
      () => log("Twitch refused to pause a quiz reward."),
    );
  }
}
