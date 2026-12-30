// The leaderboard script's side of the leaderboard service: through the service when it is there
// for this folder, on its own otherwise.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Database } from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as leaderboard from "../src/leaderboard";
import type { RunRequest } from "../src/leaderboard";
import { openSqlite, readStore, updateStore } from "../src/store";

const HANDLE = Symbol.for("stream-scripts.leaderboard.service");
const SHARED = Symbol.for("stream-scripts.leaderboard");
const NOW = "2026-07-15T16:00:00.000Z";

let root: string;
let dataDir: string; // the script's own data folder
let backingDir: string; // where the stand-in service keeps the history
let logger: {
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
};

interface StandIn {
  contract: unknown;
  dataDir: string;
  read: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
}

// A service that keeps the history in a folder of its own, so that anything the script writes to
// its data folder was written without it.
async function installService(
  overrides: Partial<StandIn> = {},
): Promise<StandIn> {
  const sqlite = await openSqlite();
  const standIn: StandIn = {
    contract: 1,
    dataDir,
    read: vi.fn((_dir: string, fn: (db: Database) => unknown) =>
      readStore(sqlite, backingDir, fn),
    ),
    update: vi.fn((_dir: string, fn: (db: Database) => unknown) =>
      updateStore(sqlite, backingDir, fn),
    ),
    ...overrides,
  };
  (globalThis as unknown as Record<symbol, unknown>)[HANDLE] = standIn;
  return standIn;
}

function run(
  trigger: RunRequest["trigger"],
  parameters: Partial<RunRequest["parameters"]> = {},
) {
  return leaderboard.run({
    parameters: { place: 0, sourceName: "Leaderboard", ...parameters },
    scriptDataDir: dataDir,
    trigger,
    firebot: {
      accounts: {
        streamer: { username: "thestreamer", userId: "900", loggedIn: true },
      },
    },
    modules: { logger } as never,
  });
}

const redeem = (redemptionId = "redemption-1") =>
  run(
    {
      type: "channel_reward",
      metadata: {
        username: "amy",
        userId: "id-amy",
        userDisplayName: "Amy",
        redemptionId,
      },
    },
    { place: 1 },
  );
const show = () => run({ type: "command", metadata: { username: "amy" } });

const pointsIn = (dir: string) => {
  const file = path.join(dir, "points.sqlite");
  return fs.existsSync(file);
};
const serviceMessages = () =>
  [logger.info, logger.warn, logger.error]
    .flatMap((fn) => fn.mock.calls.map(([message]) => String(message)))
    .filter((m) => /service/i.test(m));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-service-calls-"));
  dataDir = path.join(root, "script-data", "leaderboard");
  backingDir = path.join(root, "backing");
  logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
});

afterEach(() => {
  vi.useRealTimers();
  const holder = globalThis as unknown as Record<symbol, unknown>;
  delete holder[HANDLE];
  delete holder[SHARED];
  fs.rmSync(root, { recursive: true, force: true });
});

describe("through the service", () => {
  // @spec LB-124
  it("LB-124: records a redemption through the service's update", async () => {
    const service = await installService();
    expect(await redeem()).toMatchObject({ success: true });
    expect(service.update).toHaveBeenCalledWith(dataDir, expect.any(Function));
    expect(pointsIn(backingDir)).toBe(true);
    expect(pointsIn(dataDir)).toBe(false);
  });

  // @spec LB-124
  it("LB-124: shows the leaderboard from the service's read", async () => {
    const service = await installService();
    await redeem();
    service.read.mockClear();
    const result = await show();
    expect(result).toMatchObject({ success: true });
    expect(JSON.stringify(result.effects)).toMatch(/Amy/);
    expect(service.read).toHaveBeenCalledWith(dataDir, expect.any(Function));
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  // @spec LB-124
  it("LB-124: never opens points.sqlite itself while the service is there", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "points.sqlite"), "not a database");
    await installService();
    expect(await redeem()).toMatchObject({ success: true });
    expect(await show()).toMatchObject({ success: true });
    expect(fs.readFileSync(path.join(dataDir, "points.sqlite"), "utf8")).toBe(
      "not a database",
    );
  });

  // @spec LB-124
  it("LB-124: logs nothing about the service when it is used", async () => {
    await installService();
    await redeem();
    expect(serviceMessages()).toEqual([]);
  });
});

describe("on its own", () => {
  // @spec LB-125
  it("LB-125: opens points.sqlite itself when there is no service", async () => {
    expect(await redeem()).toMatchObject({ success: true });
    expect(pointsIn(dataDir)).toBe(true);
  });

  // @spec LB-125
  it("LB-125: opens points.sqlite itself when the service owns another folder", async () => {
    const service = await installService({
      dataDir: path.join(root, "script-data", "another"),
    });
    expect(await redeem()).toMatchObject({ success: true });
    expect(service.read).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
    expect(pointsIn(dataDir)).toBe(true);
  });

  // @spec LB-125
  it.each([2, 0, "1", undefined])(
    "LB-125: ignores a service with contract %j and opens the file itself",
    async (contract) => {
      const service = await installService({ contract });
      expect(await redeem()).toMatchObject({ success: true });
      expect(service.read).not.toHaveBeenCalled();
      expect(service.update).not.toHaveBeenCalled();
      expect(pointsIn(dataDir)).toBe(true);
    },
  );

  // @spec LB-125
  it("LB-125: logs once that it ignores a service with an unknown contract", async () => {
    await installService({ contract: 2 });
    await redeem("redemption-1");
    await redeem("redemption-2");
    await show();
    expect(serviceMessages()).toHaveLength(1);
  });

  // @spec LB-125
  it("LB-125: does not log about a missing service", async () => {
    await redeem();
    expect(serviceMessages()).toEqual([]);
  });
});
