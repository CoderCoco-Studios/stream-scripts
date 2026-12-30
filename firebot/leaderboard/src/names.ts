// The leaderboard script's manifest name. Firebot names a script's data folder after it, and the
// leaderboard service finds the history by it, so both read it from here.
// @spec LBS-004
export const LEADERBOARD_SCRIPT_NAME = "Leaderboard";

// The leaderboard service's manifest name; its data folder holds `placement-rewards.json`.
// @spec LB-140
export const SERVICE_SCRIPT_NAME = "Leaderboard Service";

// Firebot names a script's data folder after its manifest name, this way.
export function folderName(manifestName: string): string {
  return manifestName
    .replace(/[#%&{}\\<>*?/$!'":@`|=\s-]+/g, "-")
    .toLowerCase();
}
