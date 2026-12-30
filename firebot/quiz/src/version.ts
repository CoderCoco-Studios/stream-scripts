// The release version, stamped in by `firebot/build.mjs`; unreleased builds report 0.0.0-dev.
declare const __STREAM_SCRIPTS_VERSION__: string | undefined;

export const VERSION =
  typeof __STREAM_SCRIPTS_VERSION__ === "undefined"
    ? "0.0.0-dev"
    : __STREAM_SCRIPTS_VERSION__;
