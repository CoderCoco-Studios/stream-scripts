// Known Bots: an account Firebot shows with its Known Bot role earns nothing and wins nothing.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as leaderboard from "../src/leaderboard";
import type { RunRequest, ScriptResult } from "../src/leaderboard";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const CHAT = "firebot:chat";
const SHARED = Symbol.for("stream-scripts.leaderboard");
const NOT_CHECKED =
  "The giveaway draw did not happen: Firebot could not check which viewers are known bots. Try again in a moment.";

// Local times, so that the tests hold in any time zone.
const local = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).toISOString();
const NOW = local(2026, 12, 10);
const DEC = local(2026, 12, 5);

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
// The user IDs Firebot shows with the Known Bot role.
let bots: Set<string>;
let runRestrictionPredicates: ReturnType<typeof vi.fn>;
let getChatters: ReturnType<typeof vi.fn>;
let getUsersByNames: ReturnType<typeof vi.fn>;
let withManager = true;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function select(sql: string): any[] {
  if (!fs.existsSync(databaseFile())) {
    return [];
  }
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return db.exec(sql)[0]?.values ?? [];
  } catch {
    return [];
  } finally {
    db.close();
  }
}

const awards = () =>
  select("SELECT user, points, type FROM points ORDER BY rowid").map(
    ([user, points, type]) => ({ user, points, type }),
  );
const typed = (type: string) => awards().filter((award) => award.type === type);
const seen = () =>
  select("SELECT user_id FROM lurk_seen ORDER BY user_id").map(([id]) => id);

type Parameters = Partial<RunRequest["parameters"]>;

function request(
  trigger: RunRequest["trigger"],
  parameters: Parameters = {},
): RunRequest {
  return {
    parameters: {
      place: 0,
      sourceName: "Leaderboard",
      fishingBot: "examplefishingbot",
      ...parameters,
    },
    scriptDataDir: dataDir,
    trigger,
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
        bot: { username: "thebot", userId: "901", loggedIn: true },
      },
    },
    modules: {
      twitchApi: {
        streams: {
          getStreamersCurrentStream: async () => ({
            startDate: new Date(Date.now() - HOUR),
          }),
        },
        users: { getUsersByNames },
        chat: { getAllChatters: getChatters },
      },
      viewerDatabase: { getAllUsernamesWithIds: async () => [] },
      ...(withManager
        ? { restrictionManager: { runRestrictionPredicates } }
        : {}),
    },
  };
}

const event = (
  id: string,
  username: string,
  data: Record<string, unknown> = {},
  userId = `id-${username}`,
  parameters: Parameters = {},
) =>
  request(
    {
      type: "event",
      metadata: {
        username,
        userId,
        event: { id },
        eventSource: { id: "twitch" },
        eventData: {
          username,
          userId,
          userDisplayName: username,
          ...data,
        },
      },
    },
    parameters,
  );

const chat = (username: string) =>
  leaderboard.run(event("chat-message", username, { messageText: "hi" }));
const sub = (username: string) =>
  leaderboard.run(event("sub", username, { subPlan: "1000", isResub: false }));
const catches = (username: string) =>
  leaderboard.run(
    event("chat-message", "examplefishingbot", {
      messageText: `@${username} you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold`,
    }),
  );
// A redemption that places the viewer, and one that only shows they were active.
const place = (username: string) =>
  leaderboard.run(
    event(
      "channel-reward-redemption",
      username,
      { redemptionId: `r-${username}`, rewardName: "First?" },
      undefined,
      { place: 1 },
    ),
  );
const redeem = (username: string) =>
  leaderboard.run(
    event("channel-reward-redemption", username, {
      redemptionId: `r-${username}`,
    }),
  );
const viewer = (userName: string) => ({
  userId: `id-${userName}`,
  userName,
  userDisplayName: userName,
});

function lurk() {
  return leaderboard.run(
    request(
      { type: "timer", metadata: { username: "thestreamer", userId: "900" } },
      { lurk: true },
    ),
  );
}

function seed(users: string[]) {
  const db = new SQL.Database();
  db.exec(`
    CREATE TABLE points (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL,
      points INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
    PRAGMA user_version = 1;
    CREATE TABLE viewer_activity (month TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (month, user_id));
  `);
  users.forEach((user, index) => {
    db.run("INSERT INTO points VALUES (?, ?, ?, ?, ?, ?, ?)", [
      `seed-${index}`,
      `id-${user}`,
      user,
      DEC,
      700 - index * 100,
      "first-chat",
      JSON.stringify({ type: "first-chat" }),
    ]);
    db.run("INSERT INTO viewer_activity VALUES ('2026-12', ?)", [`id-${user}`]);
  });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(databaseFile(), db.export());
  db.close();
}

const draw = (
  parameters: Parameters = {},
  type: RunRequest["trigger"]["type"] = "hotkey",
) =>
  leaderboard.run(
    request(
      { type, metadata: { username: "thestreamer" } },
      { giveaway: "current", fishingBot: "", ...parameters },
    ),
  );
const messages = (result: ScriptResult) =>
  result.effects.filter((e) => e.type === CHAT).map((e) => e.message as string);
const winners = () => {
  const [row] = select("SELECT winners FROM giveaways ORDER BY rowid");
  return row ? JSON.parse(row[0]) : undefined;
};

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-knownbots-test-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  delete (globalThis as Record<symbol, unknown>)[SHARED];
  withManager = true;
  bots = new Set(["id-botty"]);
  runRestrictionPredicates = vi.fn(async (trigger: any) => ({
    success: bots.has(trigger.metadata.userId),
  }));
  getChatters = vi.fn(async () => [viewer("amy"), viewer("botty")]);
  getUsersByNames = vi.fn(async (logins: string[]) =>
    logins.map((login) => ({
      id: `id-${login}`,
      name: login,
      displayName: login,
    })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("known bots", () => {
  // @spec LB-131
  it("LB-131: asks Firebot's Known Bot role restriction for the viewer's user ID", async () => {
    await chat("botty");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(1);
    const [trigger, data] = runRestrictionPredicates.mock.calls[0];
    expect(trigger.metadata).toMatchObject({
      userId: "id-botty",
      username: "botty",
    });
    expect(data).toEqual({
      mode: "all",
      restrictions: [
        {
          type: "firebot:permissions",
          mode: "roles",
          roleIds: ["viewerlistbot"],
        },
      ],
    });
  });

  // @spec LB-132
  it("LB-132: asks once a day for a viewer, whatever the answer", async () => {
    await chat("amy");
    await chat("botty");
    await chat("amy");
    await chat("botty");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(2);
  });

  // @spec LB-132
  it("LB-132: asks again once the answer is a day old", async () => {
    await chat("amy");
    vi.advanceTimersByTime(24 * HOUR - 1);
    await chat("amy");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    await chat("amy");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(2);
  });

  // @spec LB-132
  it("LB-132: does not keep an answer that failed", async () => {
    runRestrictionPredicates.mockRejectedValueOnce(new Error("no"));
    await chat("botty");
    await chat("botty");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(2);
  });

  // @spec LB-132
  it("LB-132: does not keep an answer that took over 3 seconds", async () => {
    runRestrictionPredicates.mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const first = chat("botty");
    await vi.advanceTimersByTimeAsync(3 * SECOND);
    await first;
    await chat("botty");
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(2);
  });

  // @spec LB-133
  it("LB-133: awards a known bot no chat points and counts nothing from its message", async () => {
    await chat("botty");
    await chat("amy");
    expect(select("SELECT user FROM stream_chatters")).toEqual([["amy"]]);
    expect(awards().map((award) => award.user)).not.toContain("botty");
  });

  // @spec LB-133
  it.each([
    ["throws", () => Promise.reject(new Error("no"))],
    ["takes over 3 seconds", () => new Promise(() => {})],
  ])(
    "LB-133: counts a message as a viewer's when the check %s",
    async (_, answer) => {
      runRestrictionPredicates.mockImplementation(answer);
      const running = chat("botty");
      await vi.advanceTimersByTimeAsync(3 * SECOND);
      await running;
      expect(select("SELECT user FROM stream_chatters")).toEqual([["botty"]]);
    },
  );

  // @spec LB-133
  it("LB-133: records no placement and no activity for a known bot's redemption", async () => {
    await place("botty");
    await place("amy");
    await redeem("botty");
    await redeem("ben");
    expect(typed("placement").map((award) => award.user)).toEqual(["amy"]);
    expect(select("SELECT user_id FROM viewer_activity")).toEqual([["id-ben"]]);
  });

  // @spec LB-133
  it("LB-133: awards no points for a known bot's fishing catch", async () => {
    bots = new Set(["id-sampleviewer"]);
    await catches("SampleViewer");
    expect(typed("fishing")).toEqual([]);
    bots = new Set();
    runRestrictionPredicates.mockClear();
    delete (globalThis as Record<symbol, unknown>)[SHARED];
    await catches("SampleViewer");
    expect(typed("fishing")).toHaveLength(1);
  });

  // @spec LB-133
  it("LB-133: still counts a known bot's sub", async () => {
    await sub("botty");
    expect(typed("sub")).toEqual([{ user: "botty", points: 500, type: "sub" }]);
  });

  // @spec LB-134
  it("LB-134: awards a known bot no lurk points and gives it no last-seen time", async () => {
    await lurk();
    vi.advanceTimersByTime(MINUTE);
    await lurk();
    expect(typed("lurk")).toEqual([{ user: "amy", points: 5, type: "lurk" }]);
    expect(seen()).toEqual(["id-amy"]);
  });

  // @spec LB-134
  it("LB-134: asks about up to 50 unchecked chatters together", async () => {
    const crowd = Array.from({ length: 70 }, (_, index) =>
      viewer(`v${String(index).padStart(2, "0")}`),
    );
    getChatters.mockResolvedValue(crowd);
    await lurk();
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(50);
    expect(seen()).toHaveLength(50);
    vi.advanceTimersByTime(MINUTE);
    await lurk();
    expect(runRestrictionPredicates).toHaveBeenCalledTimes(70);
    expect(seen()).toHaveLength(70);
  });

  // @spec LB-134
  it("LB-134: gives a viewer whose check is unanswered nothing and no last-seen time, then tries again", async () => {
    getChatters.mockResolvedValue([viewer("amy")]);
    runRestrictionPredicates.mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const running = lurk();
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    await running;
    expect(seen()).toEqual([]);
    await lurk();
    expect(seen()).toEqual(["id-amy"]);
    vi.advanceTimersByTime(MINUTE);
    await lurk();
    expect(typed("lurk")).toEqual([{ user: "amy", points: 5, type: "lurk" }]);
  });

  // @spec LB-134
  it("LB-134: removes the last-seen time of a viewer who turns out to be a known bot", async () => {
    getChatters.mockResolvedValue([viewer("botty")]);
    bots = new Set();
    await lurk();
    expect(seen()).toEqual(["id-botty"]);
    bots = new Set(["id-botty"]);
    delete (globalThis as Record<symbol, unknown>)[SHARED];
    getChatters.mockResolvedValue([viewer("botty"), viewer("amy")]);
    vi.advanceTimersByTime(MINUTE);
    await lurk();
    expect(seen()).toEqual(["id-amy"]);
    expect(typed("lurk")).toEqual([]);
  });

  // @spec LB-135
  it("LB-135: leaves a known bot out of the draw", async () => {
    seed(["botty", "amy", "ben", "cat", "dan"]);
    await draw();
    expect(winners().top.map((winner: any) => winner.user)).toEqual([
      "amy",
      "ben",
      "cat",
    ]);
    expect(winners().random?.user).not.toBe("botty");
  });

  // @spec LB-135
  it("LB-135: leaves a known bot out of a practice run", async () => {
    seed(["botty", "amy"]);
    const text = messages(await draw({}, "manual")).join("\n");
    expect(text).toContain("amy");
    expect(text).not.toContain("botty");
  });

  // @spec LB-135
  it.each([
    ["throws", () => Promise.reject(new Error("no"))],
    ["is not answered in 5 seconds", () => new Promise(() => {})],
  ])("LB-135: draws nothing when a check %s", async (_, answer) => {
    seed(["amy", "ben"]);
    const bytes = fs.readFileSync(databaseFile());
    runRestrictionPredicates.mockImplementation(answer);
    const running = draw();
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    const result = await running;
    expect(messages(result)).toEqual([NOT_CHECKED]);
    expect(fs.readFileSync(databaseFile()).equals(bytes)).toBe(true);
  });

  // @spec LB-135
  it("LB-135: says so on a practice run too", async () => {
    seed(["amy"]);
    runRestrictionPredicates.mockRejectedValue(new Error("no"));
    expect(messages(await draw({}, "manual"))).toEqual([
      `🧪 Practice only, nothing saved. ${NOT_CHECKED}`,
    ]);
  });

  // @spec LB-135
  it("LB-135: uses the answers it already has", async () => {
    seed(["amy", "ben"]);
    await chat("amy");
    await chat("ben");
    runRestrictionPredicates.mockClear();
    await draw();
    expect(runRestrictionPredicates).not.toHaveBeenCalled();
  });

  // @spec LB-135
  it("LB-135: draws nothing when a viewer who became a candidate during the check has no answer", async () => {
    seed(["amy"]);
    runRestrictionPredicates.mockImplementation(async (trigger: any) => {
      if (trigger.metadata.userId === "id-zed") {
        throw new Error("no");
      }
      await new Promise((resolve) => setTimeout(resolve, SECOND));
      return { success: false };
    });
    const running = draw();
    await chat("zed");
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(messages(await running)).toEqual([NOT_CHECKED]);
    expect(winners()).toBeUndefined();
  });

  // @spec LB-133
  it("LB-133: records no placement for a known bot's channel reward", async () => {
    const reward = (username: string) =>
      leaderboard.run(
        request(
          {
            type: "channel_reward",
            metadata: {
              username,
              userId: `id-${username}`,
              redemptionId: `r-${username}`,
            },
          },
          { place: 1 },
        ),
      );
    await reward("botty");
    await reward("amy");
    expect(typed("placement").map((award) => award.user)).toEqual(["amy"]);
  });

  // @spec LB-136
  it("LB-136: treats nobody as a known bot when Firebot has no restriction manager", async () => {
    withManager = false;
    await chat("botty");
    expect(select("SELECT user FROM stream_chatters")).toEqual([["botty"]]);
    await lurk();
    vi.advanceTimersByTime(MINUTE);
    await lurk();
    expect(typed("lurk").map((award) => award.user)).toEqual(["amy", "botty"]);
  });

  // @spec LB-136
  it("LB-136: draws with no restriction manager", async () => {
    withManager = false;
    seed(["botty", "amy"]);
    await draw();
    expect(winners().top.map((winner: any) => winner.user)).toEqual([
      "botty",
      "amy",
    ]);
  });
});

// The lurk run reads the stream and the chatters at the same time as the checks.
describe("stream boundaries", () => {
  const streamEvent = (id: "stream-online" | "stream-offline") =>
    leaderboard.run(event(id, "thestreamer", {}, "900"));

  // @spec LB-130
  it.each(["stream-online", "stream-offline"] as const)(
    "LB-130: removes every last-seen time on %s",
    async (id) => {
      await lurk();
      expect(seen()).toEqual(
        ["id-amy", "id-botty"].filter((userId) => !bots.has(userId)),
      );
      await streamEvent(id);
      expect(seen()).toEqual([]);
      vi.advanceTimersByTime(MINUTE);
      await lurk();
      expect(typed("lurk")).toEqual([]);
    },
  );

  // @spec LB-130
  it("LB-130: leaves last-seen times alone for a simulated stream event", async () => {
    await lurk();
    await leaderboard.run({
      ...event("stream-online", "thestreamer", {}, "900"),
      trigger: { type: "manual", metadata: { username: "thestreamer" } },
    });
    expect(seen()).toEqual(["id-amy"]);
  });
});

describe("messages waiting for a known bot answer", () => {
  const firstChat = (user: string) =>
    select(
      `SELECT points, at FROM points WHERE user = '${user}' AND type = 'first-chat'`,
    )[0];

  // @spec LB-137
  it("LB-137: counts a message in arrival order and from its arrival time", async () => {
    await lurk();
    runRestrictionPredicates.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, SECOND));
      return { success: false };
    });
    const slow = chat("ben");
    const fast = chat("amy");
    await vi.advanceTimersByTimeAsync(SECOND);
    await Promise.all([slow, fast]);
    expect(firstChat("ben")[0]).toBeGreaterThan(firstChat("amy")[0]);
    expect(firstChat("ben")[1]).toBe(NOW);
  });

  // @spec LB-137
  it("LB-137: notes a redemption in the month it arrived, not the month it was checked", async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
    runRestrictionPredicates.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2 * SECOND));
      return { success: false };
    });
    const running = redeem("amy");
    await vi.advanceTimersByTimeAsync(2 * SECOND);
    await running;
    expect(
      select("SELECT month FROM viewer_activity WHERE user_id = 'id-amy'"),
    ).toEqual([["2026-12"]]);
  });
});

describe("a lurk run across a stream boundary", () => {
  // @spec LB-138
  it("LB-138: writes nothing when a stream starts while it waits", async () => {
    await lurk();
    expect(seen()).toEqual(["id-amy"]);
    vi.advanceTimersByTime(MINUTE);
    getChatters.mockResolvedValue([viewer("amy"), viewer("cat")]);
    runRestrictionPredicates.mockImplementation(() => new Promise(() => {}));
    const running = lurk();
    await leaderboard.run(event("stream-online", "thestreamer", {}, "900"));
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    await running;
    expect(seen()).toEqual([]);
    expect(typed("lurk")).toEqual([]);
  });
});
