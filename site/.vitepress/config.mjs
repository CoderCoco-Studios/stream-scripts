// @spec SITE-008, SITE-009
import { defineConfig } from "vitepress";
import sidebar from "./sidebar.mjs";
import { siteBase } from "./base.mjs";

export default defineConfig({
  title: "stream-scripts",
  description: "Firebot scripts for streamers: a points leaderboard, a trivia quiz and a countdown.",
  base: siteBase(process.env.SITE_BASE),
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: "Install", link: "/install" },
      { text: "Leaderboard", link: "/leaderboard/" },
      { text: "Quiz", link: "/quiz/" },
      { text: "Countdown", link: "/countdown" },
    ],
    sidebar,
    // @spec SITE-004
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/CoderCoco-Studios/stream-scripts" }],
  },
});
