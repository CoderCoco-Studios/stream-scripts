// Fishing points: LurkBaits catches announced in chat by a bot account.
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
import type { RunRequest } from "../src/leaderboard";
import { logLines } from "./logfile";

const NOW = "2026-12-09T22:17:00.000Z";
const SECOND = 1000;
const OBS = "firebot:obs-set-source-text";
const SHARED = Symbol.for("stream-scripts.leaderboard");
const BOT = "examplefishingbot";
const CATCH =
  "@SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold! You now have 68 gold";

let SQL: SqlJsStatic;
let root: string;
let dataDir: string;
let getUsersByNames: ReturnType<typeof vi.fn>;
let getAllUsernamesWithIds: ReturnType<typeof vi.fn>;
let getStream: ReturnType<typeof vi.fn>;
let info: ReturnType<typeof vi.fn>;

const databaseFile = () => path.join(dataDir, "points.sqlite");

function select(sql: string): any[] {
  if (!fs.existsSync(databaseFile())) {
    return [];
  }
  const db = new SQL.Database(fs.readFileSync(databaseFile()));
  try {
    return db.exec(sql)[0]?.values ?? [];
  } finally {
    db.close();
  }
}

const awards = () =>
  select(
    "SELECT user_id, user, at, points, data FROM points ORDER BY rowid",
  ).map(([userId, user, at, points, data]) => ({
    userId,
    user,
    at,
    points,
    data: JSON.parse(data),
  }));
const fishing = () => awards().filter((award) => award.data.type === "fishing");

type Parameters = Partial<RunRequest["parameters"]>;

interface Options extends Parameters {
  from?: string;
  type?: "event" | "manual";
}

function request(
  trigger: RunRequest["trigger"],
  parameters: Parameters = {},
): RunRequest {
  return {
    parameters: {
      place: 0,
      sourceName: "Leaderboard",
      fishingBot: BOT,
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
      logger: { info },
      twitchApi: {
        users: { getUsersByNames },
        streams: { getStreamersCurrentStream: getStream },
        chat: {
          getAllChatters: async () => [
            {
              userId: "id-bot",
              userName: "examplefishingbot",
              userDisplayName: "ExampleFishingBot",
            },
          ],
        },
      },
      viewerDatabase: { getAllUsernamesWithIds },
    },
  };
}

function say(
  messageText: string,
  { from = BOT, type = "event", ...parameters }: Options = {},
) {
  const userId = `id-${from.toLowerCase()}`;
  return leaderboard.run(
    request(
      {
        type,
        metadata: {
          username: from,
          userId,
          event: { id: "chat-message" },
          eventSource: { id: "twitch" },
          eventData: {
            username: from,
            userId,
            userDisplayName: from,
            messageText,
          },
        },
      },
      parameters,
    ),
  );
}

// Only an active viewer can win a giveaway.
const redeems = () =>
  leaderboard.run(
    request({
      type: "event",
      metadata: {
        username: "sampleviewer",
        userId: "id-sampleviewer",
        event: { id: "channel-reward-redemption" },
        eventSource: { id: "twitch" },
        eventData: { userDisplayName: "SampleViewer" },
      },
    }),
  );

const caught = (what: string, gold = "11", weight = "10.8") =>
  `@SampleViewer you caught ${what} weighing ${weight}kg worth ${gold} gold! You now have 68 gold`;

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-fishing-test-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  delete (globalThis as Record<symbol, unknown>)[SHARED];
  // Twitch knows every username asked for.
  getUsersByNames = vi.fn(async (logins: string[]) =>
    logins.map((login) => ({
      id: `id-${login}`,
      name: login,
      displayName: login === "sampleviewer" ? "SampleViewer" : login,
    })),
  );
  getAllUsernamesWithIds = vi.fn(async () => []);
  getStream = vi.fn(async () => ({ startDate: new Date(NOW) }));
  info = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("fishing points", () => {
  // @spec LB-102
  it("LB-102: awards 10 points per gold of the catch to the named viewer", async () => {
    expect(await say(CATCH)).toMatchObject({ success: true });
    expect(awards()).toEqual([
      {
        userId: "id-sampleviewer",
        user: "SampleViewer",
        at: NOW,
        points: 110,
        data: {
          type: "fishing",
          rarity: "common",
          fish: "Salmon",
          weight: 10.8,
          gold: 11,
        },
      },
    ]);
  });

  // @spec LB-102
  it.each([
    ["an epic Pike", "epic", "Pike"],
    ["a rare Rainbow Trout", "rare", "Rainbow Trout"],
    ["an uncommon Large Mouth Bass", "uncommon", "Large Mouth Bass"],
    ["a LEGENDARY Angler's Dream", "LEGENDARY", "Angler's Dream"],
  ])("LB-102: reads %j", async (what, rarity, fish) => {
    await say(caught(what));
    expect(fishing()[0].data).toMatchObject({ rarity, fish });
  });

  // @spec LB-102
  it.each([
    ["1", 10],
    ["99", 990],
    ["100", 1000],
    ["101", 1000],
    ["5000", 1000],
  ])("LB-102: %s gold is worth %i points", async (gold, points) => {
    await say(caught("a common Salmon", gold));
    expect(fishing()[0].points).toBe(points);
  });

  // @spec LB-102
  it("LB-102: counts while the stream is offline", async () => {
    getStream = vi.fn(async () => null);
    await say(CATCH);
    expect(fishing()).toHaveLength(1);
  });

  // @spec LB-102
  it("LB-102: counts every catch", async () => {
    await say(CATCH);
    await say(CATCH);
    expect(fishing()).toHaveLength(2);
  });

  // @spec LB-102
  it.each([
    "SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold!",
    "Wow! @SampleViewer you caught a common Salmon weighing 10.8kg worth 11 gold!",
    "@SampleViewer you caught nothing this time",
    "@SampleViewer you now have 68 gold",
    "@SampleViewer you caught a common Salmon weighing 10.8kg",
  ])("LB-102: records nothing for %j", async (text) => {
    expect(await say(text)).toEqual({ success: true, effects: [] });
    expect(fs.existsSync(databaseFile())).toBe(false);
  });

  // @spec LB-102
  it("LB-102: reads catches when the fishing bot is Firebot's bot account", async () => {
    await say(CATCH, { from: "thebot", fishingBot: "thebot" });
    expect(fishing()).toHaveLength(1);
  });

  // @spec LB-103
  it("LB-103: reads thousands separators", async () => {
    await say(caught("a mythic Whale", "1,234", "2,500.5"));
    expect(fishing()[0]).toMatchObject({
      points: 1000,
      data: { gold: 1234, weight: 2500.5 },
    });
  });

  // @spec LB-104
  it.each<[string, string]>([
    ["ExampleFishingBot", "examplefishingbot"],
    ["examplefishingbot", " @ExampleFishingBot "],
    ["fishbot", "FishBot"],
  ])("LB-104: reads %s with the parameter %j", async (from, fishingBot) => {
    await say(CATCH, { from, fishingBot });
    expect(fishing()).toHaveLength(1);
  });

  // @spec LB-104
  it.each<[string, string | undefined]>([
    ["someviewer", "examplefishingbot"],
    ["examplefishingbot", "fishbot"],
    ["examplefishingbot", ""],
    ["examplefishingbot", undefined],
  ])(
    "LB-104: takes no catch from %s with the parameter %j",
    async (from, fishingBot) => {
      await say(CATCH, { from, fishingBot });
      expect(fishing()).toEqual([]);
      expect(getUsersByNames).not.toHaveBeenCalled();
    },
  );

  // @spec LB-104
  it("LB-104: reads no account by default", () => {
    expect(leaderboard.getDefaultParameters().fishingBot.default).toBe("");
  });

  // @spec LB-105
  it.each(["", "examplefishingbot"])(
    "LB-105: gives the fishing bot no chat points (excluded: %j)",
    async (excludedUsers) => {
      await say("hello", { excludedUsers });
      await say(CATCH, { excludedUsers });
      expect(awards().map((award) => award.data.type)).toEqual(["fishing"]);
    },
  );

  // @spec LB-105
  it("LB-105: gives the fishing bot no lurk points", async () => {
    await leaderboard.run(
      request(
        { type: "timer", metadata: { username: "thestreamer" } },
        { lurk: true },
      ),
    );
    expect(awards()).toEqual([]);
  });

  // @spec LB-105
  it("LB-105: never draws the fishing bot", async () => {
    await say(CATCH);
    await redeems();
    // A catch naming the bot would be refused, so its points come from a redemption.
    await leaderboard.run(
      request(
        {
          type: "channel_reward",
          metadata: {
            username: "examplefishingbot",
            userId: "id-bot",
            userDisplayName: "ExampleFishingBot",
          },
        },
        { place: 1 },
      ),
    );
    const result = await leaderboard.run(
      request(
        { type: "hotkey", metadata: { username: "thestreamer" } },
        { giveaway: "current" },
      ),
    );
    expect(result.effects[0].message).toBe(
      "🎉 December 2026 giveaway winners! 1st SampleViewer (110 pts)",
    );
  });

  // The bot's display name need not resemble its username, and records hold display names.
  async function drawWithLocalizedBot() {
    await say(CATCH);
    await redeems();
    await leaderboard.run(
      request(
        {
          type: "channel_reward",
          metadata: {
            username: BOT,
            userId: `id-${BOT}`,
            userDisplayName: "釣りボット",
          },
        },
        { place: 1 },
      ),
    );
    return leaderboard.run(
      request(
        { type: "hotkey", metadata: { username: "thestreamer" } },
        { giveaway: "current" },
      ),
    );
  }

  // @spec LB-105
  it("LB-105: never draws a fishing bot with a localized display name", async () => {
    const result = await drawWithLocalizedBot();
    expect(getUsersByNames).toHaveBeenCalledWith([BOT]);
    expect(result.effects[0].message).toBe(
      "🎉 December 2026 giveaway winners! 1st SampleViewer (110 pts)",
    );
  });

  // @spec LB-064, LB-105
  it("LB-064: draws nobody when Twitch cannot look up the fishing bot", async () => {
    await say(CATCH);
    getUsersByNames = vi.fn(async () => []);
    const result = await leaderboard.run(
      request(
        { type: "hotkey", metadata: { username: "thestreamer" } },
        { giveaway: "current" },
      ),
    );
    expect(result.effects[0].message).toContain(
      "The giveaway draw did not happen",
    );
  });

  // @spec LB-105
  it("LB-105: looks the fishing bot up along with the excluded usernames", async () => {
    await leaderboard.run(
      request(
        { type: "hotkey", metadata: { username: "thestreamer" } },
        { giveaway: "current", excludedUsers: "nightbot" },
      ),
    );
    expect(getUsersByNames).toHaveBeenCalledWith(["nightbot", BOT]);
  });

  // @spec LB-106
  it("LB-106: looks the name up on Twitch in lower case", async () => {
    await say(CATCH);
    expect(getUsersByNames).toHaveBeenCalledWith(["sampleviewer"]);
    expect(getAllUsernamesWithIds).not.toHaveBeenCalled();
  });

  const localized =
    "@テスト視聴者 you caught a common Salmon weighing 1kg worth 2 gold!";
  const knownViewers = async () => [
    { id: "id-jp", username: "jpviewer", displayName: "テスト視聴者" },
  ];

  // @spec LB-106
  it("LB-106: finds a localized display name in the Firebot viewer database", async () => {
    getAllUsernamesWithIds = vi.fn(knownViewers);
    await say(localized);
    expect(fishing()).toEqual([
      expect.objectContaining({
        userId: "id-jp",
        user: "テスト視聴者",
        points: 20,
      }),
    ]);
    expect(getUsersByNames).not.toHaveBeenCalled();
  });

  // @spec LB-106
  it.each([
    ["finds nobody", async () => []],
    [
      "fails",
      async () => {
        throw new Error("no");
      },
    ],
    ["does not answer", () => new Promise(() => {})],
  ])(
    "LB-106: falls back to the viewer database when Twitch %s",
    async (_, answer) => {
      getUsersByNames = vi.fn(answer);
      getAllUsernamesWithIds = vi.fn(async () => [
        { id: "id-sv", username: "sampleviewer", displayName: "SampleViewer" },
      ]);
      const result = say(CATCH);
      await vi.advanceTimersByTimeAsync(3 * SECOND);
      await result;
      expect(fishing()).toEqual([
        expect.objectContaining({ userId: "id-sv", user: "SampleViewer" }),
      ]);
    },
  );

  // @spec LB-107
  it.each([
    ["knows nobody", async () => []],
    ["does not answer", () => new Promise(() => {})],
  ])(
    "LB-107: records nothing and logs it when the viewer database %s",
    async (_, answer) => {
      getUsersByNames = vi.fn(async () => []);
      getAllUsernamesWithIds = vi.fn(answer);
      const result = say(CATCH);
      await vi.advanceTimersByTimeAsync(3 * SECOND);
      expect(await result).toEqual({ success: true, effects: [] });
      expect(fs.existsSync(databaseFile())).toBe(false);
      const lines = logLines(dataDir).filter((line) =>
        line.includes("catch not recorded"),
      );
      expect(lines).toHaveLength(1);
      expect(lines[0].toLowerCase()).not.toContain("sampleviewer");
    },
  );

  // @spec LB-108
  it.each(["TheStreamer", "TheBot", "ExampleFishingBot", "Excluded"])(
    "LB-108: gives %s nothing for a catch",
    async (name) => {
      getUsersByNames = vi.fn(async ([login]: string[]) => [
        {
          id: { thestreamer: "900", thebot: "901" }[login] ?? `id-${login}`,
          name: login,
          displayName: name,
        },
      ]);
      await say(CATCH.replace("SampleViewer", name), {
        excludedUsers: "excluded, examplefishingbot",
      });
      expect(awards()).toEqual([]);
    },
  );

  // @spec LB-108
  it("LB-108: records nothing for a catch worth no gold", async () => {
    await say(caught("a common Boot", "0"));
    expect(awards()).toEqual([]);
  });

  // @spec LB-108
  it("LB-108: records nothing for a simulated message", async () => {
    await say(CATCH, { type: "manual" });
    expect(awards()).toEqual([]);
  });

  // @spec LB-109
  it("LB-109: updates OBS and posts no chat message", async () => {
    const result = await say(CATCH);
    expect(result.effects.map((effect) => effect.type)).toEqual([OBS]);
    expect(result.effects[0].text).toBe(
      "🏆 Leaderboard\n1. SampleViewer - 110 pts",
    );
  });
});
