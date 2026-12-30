// Known Bots: accounts Firebot shows with its Known Bot role earn nothing and win nothing. A script
// is not told a viewer's roles, but it is given Firebot's restriction manager, whose Roles & Ranks
// restriction checks them.
import { nowMs } from "./clock";
import { noteFallback, shared, type FirebotModules } from "./firebot";

const KEPT_FOR_MS = 24 * 60 * 60 * 1000;
export const CHAT_CHECK_MS = 3 * 1000;
export const LURK_CHECK_MS = 4 * 1000;
export const DRAW_CHECK_MS = 5 * 1000;
export const LURK_CHECKS_PER_RUN = 50;

// A restriction that passes for a viewer who has the Known Bot role.
const KNOWN_BOT_RESTRICTION = {
  mode: "all",
  restrictions: [
    { type: "firebot:permissions", mode: "roles", roleIds: ["viewerlistbot"] },
  ],
};

export interface Asked {
  userId: string;
  username?: string;
}

// Where Firebot offers no restriction manager there is no check, and nobody is a bot.
// @spec LB-136
export function canCheckKnownBots(
  modules: FirebotModules | undefined,
): boolean {
  return (
    typeof modules?.restrictionManager?.runRestrictionPredicates === "function"
  );
}

// The answer kept for the viewer, if it is less than a day old.
// @spec LB-132
export function keptAnswer(userId: string): boolean | undefined {
  const kept = shared().knownBots?.get(userId);
  return kept && nowMs() - kept.askedAt < KEPT_FOR_MS ? kept.bot : undefined;
}

// Undefined when Firebot does not answer.
// @spec LB-131
async function ask(
  modules: FirebotModules,
  { userId, username }: Asked,
): Promise<boolean | undefined> {
  try {
    const result = await modules.restrictionManager!.runRestrictionPredicates!(
      { type: null, metadata: { userId, ...(username ? { username } : {}) } },
      KNOWN_BOT_RESTRICTION,
    );
    return result ? result.success === true : undefined;
  } catch {
    noteFallback(
      "known-bot",
      "the Known Bot check failed, so the viewer's status is unknown.",
    );
    return undefined;
  }
}

// What is known about a viewer without asking: false where nobody can be checked, the kept answer,
// or undefined when the viewer has to be asked about.
export function knownBotNow(
  modules: FirebotModules | undefined,
  userId: string,
): boolean | undefined {
  return canCheckKnownBots(modules) ? keptAnswer(userId) : false;
}

// Asks about viewers with no kept answer, together, and returns the answers that arrived within
// `limitMs`, kept ones included. A viewer missing from the result has no answer. An answer that
// arrives late is not kept.
// @spec LB-132, LB-134, LB-135, LB-136
export async function knownBotAnswers(
  modules: FirebotModules | undefined,
  viewers: Asked[],
  limitMs: number,
  mostAsked = Infinity,
): Promise<Map<string, boolean>> {
  const answers = new Map<string, boolean>();
  const missing = new Map<string, Asked>();
  for (const viewer of viewers) {
    const known = knownBotNow(modules, viewer.userId);
    if (known !== undefined) {
      answers.set(viewer.userId, known);
    } else if (missing.size < mostAsked) {
      missing.set(viewer.userId, viewer);
    }
  }
  if (missing.size === 0) {
    return answers;
  }

  const state = shared();
  state.knownBots ??= new Map();
  let open = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const asked = [...missing.values()].map(async (viewer) => {
    const bot = await ask(modules!, viewer);
    if (!open || bot === undefined) {
      return;
    }
    answers.set(viewer.userId, bot);
    state.knownBots!.set(viewer.userId, { bot, askedAt: nowMs() });
  });
  try {
    await Promise.race([
      Promise.all(asked),
      new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs))),
    ]);
    if ([...missing.keys()].some((userId) => !answers.has(userId))) {
      noteFallback(
        "known-bot",
        "Firebot did not answer the Known Bot check in time, so the viewer's status is unknown.",
      );
    }
  } finally {
    open = false;
    clearTimeout(timer);
  }
  return answers;
}

// Whether one viewer is a known bot, asking only when no answer is kept. A check that cannot be
// made counts as not a bot.
// @spec LB-133
export function isKnownBot(
  modules: FirebotModules | undefined,
  viewer: Asked,
): boolean | Promise<boolean> {
  const known = knownBotNow(modules, viewer.userId);
  if (known !== undefined) {
    return known;
  }
  return knownBotAnswers(modules, [viewer], CHAT_CHECK_MS).then(
    (answers) => answers.get(viewer.userId) === true,
  );
}
