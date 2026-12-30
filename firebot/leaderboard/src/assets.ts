// The interface of each page the service serves, built by web-ui/build.mjs and embedded in the service script.
// @spec WUI-002
import overlay from "../../../web-ui/dist/overlay.json";
import app from "../../../web-ui/dist/app.json";

export const PAGE_ASSETS: Record<
  "app" | "overlay",
  { js: string; css: string }
> = { app, overlay };
