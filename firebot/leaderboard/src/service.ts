// The leaderboard service: a Firebot startup script that owns the points history while Firebot
// runs and serves a read-only page of the standings. Specified (LBS-*), not built yet: every
// export throws, so the tests fail one by one rather than on a missing module.

export interface ServiceModules {
  logger?: {
    info?: (message: string) => void;
    warn?: (message: string) => void;
    error?: (message: string) => void;
  };
  httpServer?: {
    registerCustomRoute?: (
      prefix: string,
      route: string,
      method: string,
      callback: (request: unknown, response: unknown) => unknown,
    ) => boolean;
  };
}

export interface ServiceRunRequest {
  scriptDataDir: string;
  modules?: ServiceModules;
}

const NOT_BUILT = "The leaderboard service is not built yet.";

export function getScriptManifest(): { name: string; description: string; author: string; version: string; startupOnly: boolean } {
  throw new Error(NOT_BUILT);
}

export function getDefaultParameters(): Record<string, never> {
  throw new Error(NOT_BUILT);
}

export async function run(_runRequest: ServiceRunRequest): Promise<void> {
  throw new Error(NOT_BUILT);
}
