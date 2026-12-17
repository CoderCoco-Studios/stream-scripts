// The interface of each page the service serves, built by web-ui/build.mjs and embedded in the service script.
// @spec WUI-002
import overlay from "../../../web-ui/dist/overlay.json";
import standings from "../../../web-ui/dist/standings.json";

export const PAGE_ASSETS: Record<"standings" | "overlay", { js: string; css: string }> = { standings, overlay };
