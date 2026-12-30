// The routes the Practice screen and the First? Settings screen use.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as service from "../src/service";

const HANDLE = Symbol.for("stream-scripts.leaderboard.service");
const SAME = "http://localhost:7472";

let root: string;
let serviceDir: string;
let gets: Map<string, (request: unknown, response: unknown) => unknown>;
let posts: Map<string, (request: unknown, response: unknown) => unknown>;
let logger: {
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
};

interface Reply {
  statusCode: number;
  body: string;
}

function response(): Reply & Record<string, unknown> {
  const res = { statusCode: 200, body: "" } as Reply & Record<string, unknown>;
  res.status = (code: number) => ((res.statusCode = code), res);
  res.set = () => res;
  res.send = (body: string) => ((res.body = body), res);
  return res;
}

async function call(
  table: typeof gets,
  route: string,
  form: Record<string, string> = {},
  options: { address?: string; host?: string; origin?: string | null } = {},
): Promise<Reply> {
  const handler = table.get(route);
  if (!handler) {
    throw new Error(`No route ${route}`);
  }
  const res = response();
  const headers: Record<string, string> = {
    host: options.host ?? "localhost:7472",
  };
  if (options.origin !== null) {
    headers.origin = options.origin ?? SAME;
  }
  await handler(
    {
      headers,
      body: form,
      socket: { remoteAddress: options.address ?? "127.0.0.1" },
    },
    res,
  );
  return res;
}

const get = (route: string, options = {}) => call(gets, route, {}, options);
const post = (route: string, form: Record<string, string>, options = {}) =>
  call(posts, route, form, options);
const json = (reply: Reply) => JSON.parse(reply.body);

const reward = {
  id: "r1",
  title: "First?",
  cost: 100,
  isEnabled: false,
  isPaused: false,
  shouldRedemptionsSkipRequestQueue: true,
  maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 },
  maxPerUserPerStreamSetting: { isEnabled: true, maxPerUserPerStream: 1 },
};
let update: ReturnType<typeof vi.fn>;

async function launch(withRewards = false) {
  update = vi.fn(async () => true);
  await service.run({
    scriptDataDir: serviceDir,
    modules: {
      logger,
      httpServer: {
        registerCustomRoute: (
          prefix: string,
          route: string,
          method: string,
          callback: (request: unknown, response: unknown) => unknown,
        ) => {
          if (prefix === "leaderboard") {
            (method.toUpperCase() === "GET" ? gets : posts).set(
              route,
              callback,
            );
          }
          return true;
        },
      },
      ...(withRewards
        ? {
            eventManager: { on: vi.fn() },
            twitchApi: {
              streams: { getStreamersCurrentStream: async () => null },
              channelRewards: {
                getCustomChannelRewards: async () => [reward],
                createCustomChannelReward: vi.fn(),
                updateCustomChannelReward: update,
              },
            },
          }
        : {}),
    },
  } as never);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "practice-routes-"));
  serviceDir = path.join(root, "leaderboard-service");
  fs.mkdirSync(serviceDir, { recursive: true });
  gets = new Map();
  posts = new Map();
  logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
});

afterEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[HANDLE];
  fs.rmSync(root, { recursive: true, force: true });
});

describe("practice routes", () => {
  // @spec PRC-031
  it("PRC-031: registers the practice and preview routes apart from the standings routes", async () => {
    await launch();
    expect([...gets.keys()]).toEqual(
      expect.arrayContaining(["practice", "practice-standings"]),
    );
    expect([...posts.keys()]).toEqual(
      expect.arrayContaining(["practice", "placement-preview"]),
    );
  });

  // @spec PRC-032
  it.each([
    ["a remote address", { address: "203.0.113.5" }],
    ["a host that is not this machine", { host: "example.com" }],
  ])("PRC-032: answers 403 to a GET from %s", async (_name, options) => {
    await launch();
    expect((await get("practice", options)).statusCode).toBe(403);
    expect((await get("practice-standings", options)).statusCode).toBe(403);
  });

  // @spec PRC-032
  it.each([
    ["no origin", { origin: null }],
    ["another site as its origin", { origin: "http://evil.example" }],
    ["a remote address", { address: "203.0.113.5" }],
  ])("PRC-032: changes nothing for a POST with %s", async (_name, options) => {
    await launch();
    expect(
      (await post("practice", { action: "begin" }, options)).statusCode,
    ).toBe(403);
    expect(json(await get("practice")).active).toBe(false);
    expect(fs.existsSync(path.join(serviceDir, "practice"))).toBe(false);
  });

  // @spec PRC-033
  it("PRC-033: answers that nothing is running, then the stage's state once begun", async () => {
    await launch();
    expect(json(await get("practice"))).toEqual({ active: false });
    expect((await post("practice", { action: "begin" })).statusCode).toBe(200);
    const body = json(await get("practice"));
    expect(body.active).toBe(true);
    expect(body.state).toMatchObject({
      live: false,
      reward: { title: "First?", places: 10, taken: [] },
    });
    expect(body.state.viewers).toHaveLength(12);
  });

  // @spec PRC-035
  it("PRC-035: refuses a viewer who is not on the stage and minutes that are not offered", async () => {
    await launch();
    await post("practice", { action: "begin" });
    const stranger = await post("practice", {
      action: "chat",
      viewer: "nobody",
      text: "hi",
    });
    expect(stranger.statusCode).toBe(400);
    expect(json(stranger).error).toBeTruthy();
    expect(
      (await post("practice", { action: "advance", minutes: "7" })).statusCode,
    ).toBe(400);
  });

  // @spec PRC-037, PRC-034, PRC-008, PRC-006
  it("PRC-034: a redemption in practice is on the practice standings and never in the real history", async () => {
    const real = path.join(root, "leaderboard");
    fs.mkdirSync(real, { recursive: true });
    fs.writeFileSync(path.join(real, "points.sqlite"), "real");
    await launch();
    await post("practice", { action: "begin" });
    await post("practice", { action: "start-stream" });
    const done = json(
      await post("practice", { action: "redeem", viewer: "practice_amy" }),
    );
    expect(done.result).toMatchObject({ ok: true, place: 1, points: 500 });
    const standings = json(await get("practice-standings"));
    expect(
      standings.allTime.rows.map((row: { name: string }) => row.name),
    ).toContain("practice_amy");
    expect(fs.readFileSync(path.join(real, "points.sqlite"), "utf8")).toBe(
      "real",
    );
  });

  // @spec PRC-009
  it("PRC-009: wiping ends the stage and deletes only the practice folder", async () => {
    fs.writeFileSync(path.join(serviceDir, "placement-rewards.json"), "{}");
    await launch();
    await post("practice", { action: "begin" });
    await post("practice", { action: "start-stream" });
    await post("practice", {
      action: "chat",
      viewer: "practice_amy",
      text: "hi",
    });
    expect(
      fs.existsSync(path.join(serviceDir, "practice", "points.sqlite")),
    ).toBe(true);
    const wiped = json(await post("practice", { action: "wipe" }));
    expect(wiped.active).toBe(false);
    expect(fs.existsSync(path.join(serviceDir, "practice"))).toBe(false);
    expect(fs.existsSync(path.join(serviceDir, "placement-rewards.json"))).toBe(
      true,
    );
  });
});

describe("showing the reward while offline", () => {
  const on = () =>
    fs.writeFileSync(
      path.join(serviceDir, "placement-rewards.json"),
      JSON.stringify({ enabled: true }),
    );

  // @spec PRC-048, PRC-049
  it("PRC-049: show enables the reward whatever the stream", async () => {
    on();
    await launch(true);
    const res = await post("placement-preview", { show: "true" });
    expect(res.statusCode).toBe(200);
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ id: "r1", isEnabled: true }),
      ),
    );
  });

  // @spec PRC-050
  it("PRC-050: hide disables it", async () => {
    on();
    await launch(true);
    // Let the startup update finish first, so only the Hide request can disable the reward.
    await new Promise((resolve) => setTimeout(resolve, 50));
    reward.isEnabled = true;
    update.mockClear();
    try {
      await post("placement-preview", { show: "false" });
      await vi.waitFor(() =>
        expect(update).toHaveBeenCalledWith(
          expect.objectContaining({ id: "r1", isEnabled: false }),
        ),
      );
    } finally {
      reward.isEnabled = false;
    }
  });

  // @spec PRC-051
  it("PRC-051: refuses when the reward is switched off in Settings, or show is not true or false", async () => {
    await launch(true);
    const off = await post("placement-preview", { show: "true" });
    expect(off.statusCode).toBe(400);
    expect(json(off).error).toBeTruthy();
    on();
    expect(
      (await post("placement-preview", { show: "maybe" })).statusCode,
    ).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  // @spec PRC-052
  it("PRC-052: refuses a request that is not from the page or the machine", async () => {
    on();
    await launch(true);
    expect(
      (await post("placement-preview", { show: "true" }, { origin: null }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await post(
          "placement-preview",
          { show: "true" },
          { address: "203.0.113.5" },
        )
      ).statusCode,
    ).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  // @spec PRC-051
  it("PRC-051: says so when Firebot offers no rewards", async () => {
    on();
    await launch(false);
    expect((await post("placement-preview", { show: "true" })).statusCode).toBe(
      400,
    );
  });
});
