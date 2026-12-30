// The Firebot setup file, checked against the script it configures. Its shape follows
// Firebot 5.67.0 (types/setups.ts, setup-manager.ts and the import setup modal).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scanText } from "../../../tools/check-generic.mjs";
import { getDefaultParameters } from "../src/leaderboard";

const text = readFileSync(
  new URL("../leaderboard.firebotsetup", import.meta.url),
  "utf8",
);
const load = () => JSON.parse(text);

const OBS = "%%LEADERBOARD_TEXT_SOURCE%%";
const EXCLUDED = "%%LEADERBOARD_EXCLUDED_USERS%%";
const FISHING_BOT = "%%LEADERBOARD_FISHING_BOT%%";

const DEFAULTS = Object.fromEntries(
  Object.entries(getDefaultParameters()).map(([name, definition]) => [
    name,
    definition.default,
  ]),
);

const EVENTS = [
  "chat-message",
  "stream-online",
  "stream-offline",
  "raid-sent-off",
  "sub",
  "subs-gifted",
  "community-subs-gifted",
  "cheer",
  "bits-powerup-message-effect",
  "bits-powerup-celebration",
  "bits-powerup-gigantified-emote",
  "raid",
  "watch-streak",
  "channel-reward-redemption",
  "channel-reward-redemption-single-message-bypass-sub-mode",
  "channel-reward-redemption-send-highlighted-message",
  "channel-reward-redemption-random-sub-emote-unlock",
  "channel-reward-redemption-chosen-sub-emote-unlock",
  "channel-reward-redemption-chosen-modified-sub-emote-unlock",
];

// What importing again matches on. Changing one leaves the old component beside the new one.
const IDS = {
  "chat-message": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e01",
  "stream-online": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e02",
  "stream-offline": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e03",
  "raid-sent-off": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e19",
  sub: "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e04",
  "subs-gifted": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e05",
  "community-subs-gifted": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e06",
  cheer: "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e07",
  "bits-powerup-message-effect": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e08",
  "bits-powerup-celebration": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e09",
  "bits-powerup-gigantified-emote": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e10",
  raid: "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e11",
  "watch-streak": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e12",
  "channel-reward-redemption": "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e13",
  "channel-reward-redemption-single-message-bypass-sub-mode":
    "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e14",
  "channel-reward-redemption-send-highlighted-message":
    "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e15",
  "channel-reward-redemption-random-sub-emote-unlock":
    "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e16",
  "channel-reward-redemption-chosen-sub-emote-unlock":
    "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e17",
  "channel-reward-redemption-chosen-modified-sub-emote-unlock":
    "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e18",
  lurk: "a7c1e5f9-2b4d-4c6e-8a0b-7d9f1c3e5a01",
  "!leaderboard": "c1b7a2d3-4e5f-4a6b-9c7d-2b3c4d5e6f01",
  "!monthly": "c1b7a2d3-4e5f-4a6b-9c7d-2b3c4d5e6f02",
  "!endstream": "c1b7a2d3-4e5f-4a6b-9c7d-2b3c4d5e6f03",
  "!giveaway": "c1b7a2d3-4e5f-4a6b-9c7d-2b3c4d5e6f04",
  first: "b0a6f1c2-3d4e-4f5a-8b6c-1a2b3c4d5e21",
};

const setup = load();
const { commands, presetEffectLists, timers, eventGroups } = setup.components;
const allEvents = eventGroups.flatMap((group: any) => group.events);
// The First? reward event is the one that runs the script with a place.
const isRewardEvent = (e: any) => e.name === "Leaderboard: First? reward";
const rewardEvents = allEvents.filter(isRewardEvent);
const events = allEvents.filter((e: any) => !isRewardEvent(e));
const event = (id: string) => events.find((e: any) => e.eventId === id);
const command = (trigger: string) =>
  commands.find((c: any) => c.trigger === trigger);
const rewardEvent = (place: string) =>
  rewardEvents.find((e: any) => e.name.toLowerCase().includes(place));
const components = [...allEvents, ...commands, ...presetEffectLists, ...timers];
const allOf = (c: any) => [
  ...c.eventGroups.flatMap((group: any) => group.events),
  ...c.commands,
  ...c.presetEffectLists,
  ...c.timers,
];
const effects = components.flatMap((component: any) => component.effects.list);

// The one effect of a component, with the parameters that differ from the script's defaults.
function changed(component: any) {
  expect(component.effects.list).toHaveLength(1);
  const { parameters } = component.effects.list[0];
  return Object.fromEntries(
    Object.entries(parameters).filter(
      ([name, value]) => value !== DEFAULTS[name],
    ),
  );
}

// What Firebot's import does with the answers (SetupManager.replaceQuestionAnswers).
function imported(answers: Record<string, string> = {}) {
  const file = load();
  // The import modal fills in a non-empty default answer, then refuses any missing answer.
  for (const question of file.importQuestions) {
    if (question.defaultAnswer) {
      question.answer = question.defaultAnswer;
    }
    if (question.replaceToken in answers) {
      question.answer = answers[question.replaceToken];
    }
    expect(question.answer, question.question).not.toBeUndefined();
  }
  const replace = (data: any) => {
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "string") {
        data[key] = file.importQuestions.reduce(
          (result: string, q: any) =>
            result.split(q.replaceToken).join(q.answer),
          value,
        );
      } else if (value && typeof value === "object") {
        replace(value);
      }
    }
  };
  replace(file.components);
  return file.components;
}

describe("Firebot setup file", () => {
  it("has what the import modal needs", () => {
    expect(setup.name).toBeTruthy();
    expect(typeof setup.description).toBe("string");
    expect(setup.author).toBe("stream-scripts");
    expect(setup.version).toBeGreaterThan(0);
    expect(setup.requireCurrency).toBe(false);
    for (const question of setup.importQuestions) {
      expect(question).toMatchObject({
        id: expect.any(String),
        question: expect.any(String),
        answerType: "text",
      });
    }
  });

  // @spec LB-118
  it("LB-118: holds the events in one active event set with a fixed id and none on the main list", () => {
    expect(setup.components.events).toEqual([]);
    expect(eventGroups).toHaveLength(1);
    // The set's id is its own, not any component's.
    expect(components.map((c: any) => c.id)).not.toContain(eventGroups[0].id);
    expect(eventGroups[0]).toMatchObject({
      name: "Leaderboard",
      active: true,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(eventGroups[0].events).toHaveLength(EVENTS.length + 1);
  });

  // @spec LB-119
  it("LB-119: tags the four commands and lists the tag's definition for the installer", () => {
    const [tag] = setup.streamScriptsSortTags.commands;
    expect(setup.streamScriptsSortTags).toEqual({
      commands: [{ id: tag.id, name: "Leaderboard" }],
    });
    expect(commands).toHaveLength(4);
    for (const c of commands) {
      expect(c.sortTags).toEqual([tag.id]);
    }
  });

  // @spec LB-078
  it("LB-078: has one active event for every Twitch event the script reads", () => {
    expect(events.map((e: any) => e.eventId).sort()).toEqual(
      [...EVENTS].sort(),
    );
    for (const e of events) {
      expect(e).toMatchObject({
        sourceId: "twitch",
        active: true,
        name: expect.any(String),
        sortTags: [],
      });
    }
  });

  // @spec LB-079
  it("LB-079: !leaderboard shows all time in chat and updates OBS", () => {
    expect(command("!leaderboard")).toMatchObject({
      active: true,
      type: "custom",
    });
    expect(changed(command("!leaderboard"))).toEqual({ sourceName: OBS });
  });

  // @spec LB-080
  it("LB-080: !monthly shows this month in chat only", () => {
    expect(command("!monthly")).toMatchObject({ active: true });
    expect(changed(command("!monthly"))).toEqual({ period: "month" });
  });

  // @spec LB-081
  it("LB-081: !endstream ends the stream", () => {
    expect(command("!endstream")).toMatchObject({ active: true });
    expect(changed(command("!endstream"))).toEqual({
      endStream: true,
      sourceName: OBS,
    });
  });

  // @spec LB-082
  it("LB-082: !giveaway draws last month without support points", () => {
    expect(command("!giveaway")).toMatchObject({ active: true });
    expect(changed(command("!giveaway"))).toEqual({
      giveaway: "previous",
      excludedUsers: EXCLUDED,
      fishingBot: FISHING_BOT,
    });
    expect(
      command("!giveaway").effects.list[0].parameters.giveawaySupport,
    ).toBe(false);
  });

  // @spec LB-083
  it("LB-083: only the streamer can use !endstream and !giveaway", () => {
    for (const trigger of ["!endstream", "!giveaway"]) {
      expect(command(trigger).restrictionData).toEqual({
        mode: "all",
        sendFailMessage: false,
        restrictions: [
          {
            id: expect.any(String),
            type: "firebot:permissions",
            mode: "roles",
            roleIds: ["broadcaster"],
            ranks: [],
          },
        ],
      });
    }
    for (const trigger of ["!leaderboard", "!monthly"]) {
      expect(command(trigger).restrictionData.restrictions).toEqual([]);
    }
  });

  // @spec LB-084
  it("LB-084: has one active First? reward event, for any reward, with no name filter", () => {
    expect(rewardEvents).toHaveLength(1);
    expect(setup.components.presetEffectLists).toEqual([]);
    (["first"] as const).forEach((name, index) => {
      const e = rewardEvent(name);
      expect(e).toMatchObject({
        sourceId: "twitch",
        eventId: "channel-reward-redemption",
        active: true,
        sortTags: [],
      });
      expect(e.filterData).toBeUndefined();
      expect(changed(e)).toEqual({
        place: index + 1,
        sourceName: OBS,
        excludedUsers: EXCLUDED,
        fishingBot: FISHING_BOT,
      });
    });
  });

  // @spec LB-120
  it("LB-120: asks nothing about the First? reward's name and filters no event on a reward name", () => {
    expect(setup.importQuestions.map((q: any) => q.id)).toEqual([
      "leaderboard-text-source",
      "leaderboard-excluded-users",
      "leaderboard-fishing-bot",
    ]);
    expect(text).not.toContain("firebot:reward-name");
    expect(allEvents.filter((e: any) => e.filterData)).toEqual([]);
  });

  // @spec LB-085
  it("LB-085: every effect runs the script with exactly its parameters", () => {
    expect(effects).toHaveLength(components.length);
    for (const effect of effects) {
      expect(effect).toMatchObject({
        type: "firebot:customscript",
        scriptName: "leaderboard.js",
        active: true,
      });
      expect(Object.keys(effect.parameters).sort()).toEqual(
        Object.keys(DEFAULTS).sort(),
      );
      for (const [name, value] of Object.entries(effect.parameters)) {
        expect(typeof value, name).toBe(typeof DEFAULTS[name]);
        const { options } =
          getDefaultParameters()[
            name as keyof ReturnType<typeof getDefaultParameters>
          ];
        if (options) {
          expect(Object.keys(options)).toContain(value);
        }
      }
    }
    const on = (parameter: string) =>
      components.filter(
        (c: any) =>
          c.effects.list[0].parameters[parameter] !== DEFAULTS[parameter],
      );
    expect(on("endStream")).toEqual([command("!endstream")]);
    expect(on("giveaway")).toEqual([command("!giveaway")]);
    expect(on("lurk")).toEqual(timers);
  });

  // @spec LB-086
  it("LB-086: everything that updates OBS shows the same period", () => {
    for (const { parameters } of effects) {
      if (parameters.sourceName) {
        expect(parameters.period).toBe("all-time");
      }
    }
  });

  // @spec LB-087
  it("LB-087: asks for the text source name and puts it wherever OBS is updated", () => {
    expect(
      setup.importQuestions.find((q: any) => q.replaceToken === OBS)
        .defaultAnswer,
    ).toBe("Leaderboard");
    const after = imported({ [OBS]: "My Board" });
    const named = allOf(after)
      .filter(
        (c: any) => c.effects.list[0].parameters.sourceName === "My Board",
      )
      .map((c: any) => c.id);
    const expected = [
      ...events.filter(
        (e: any) =>
          e.eventId !== "stream-online" &&
          !e.eventId.startsWith("channel-reward-redemption"),
      ),
      command("!leaderboard"),
      command("!endstream"),
      ...rewardEvents,
      ...timers,
    ].map((c: any) => c.id);
    expect(named.sort()).toEqual(expected.sort());
  });

  const redemptionIds = () =>
    [...events, ...rewardEvents]
      .filter((e: any) => e.eventId.startsWith("channel-reward-redemption"))
      .map((e: any) => e.id);

  // @spec LB-088
  it("LB-088: asks for excluded usernames for chat points, activity and the giveaway", () => {
    const after = imported({ [EXCLUDED]: "nightbot, streamelements" });
    const excluding = allOf(after)
      .filter(
        (c: any) =>
          c.effects.list[0].parameters.excludedUsers ===
          "nightbot, streamelements",
      )
      .map((c: any) => c.id);
    expect(excluding.sort()).toEqual(
      [
        event("chat-message").id,
        command("!giveaway").id,
        timers[0].id,
        ...redemptionIds(),
      ].sort(),
    );
  });

  // @spec LB-089
  it("LB-089: imports with the excluded usernames question left empty", () => {
    const after = imported();
    const all = allOf(after);
    for (const c of all) {
      expect(c.effects.list[0].parameters.excludedUsers).toBe("");
    }
    expect(JSON.stringify(after)).not.toContain("%%");
  });

  // @spec LB-090
  it("LB-090: component IDs are unique and never change", () => {
    const actual = Object.fromEntries([
      ...events.map((e: any) => [e.eventId, e.id]),
      ...commands.map((c: any) => [c.trigger, c.id]),
      ...["first"].map((name) => [name, rewardEvent(name).id]),
      ["lurk", timers[0].id],
    ]);
    expect(actual).toEqual(IDS);
    const every = [
      eventGroups[0].id,
      ...components.map((c: any) => c.id),
      ...components.map((c: any) => c.effects.id),
      ...effects.map((e: any) => e.id),
      ...commands.flatMap((c: any) =>
        c.restrictionData.restrictions.map((r: any) => r.id),
      ),
    ];
    expect(new Set(every).size).toBe(every.length);
  });

  // Field names are Firebot 5.67.0's Timer type; the interval is in seconds.
  // @spec LB-101
  it("LB-101: has a timer that awards lurk points every minute while live", () => {
    expect(timers).toHaveLength(1);
    expect(timers[0]).toMatchObject({
      name: expect.any(String),
      active: true,
      interval: 60,
      requiredChatLines: 0,
      onlyWhenLive: true,
      sortTags: [],
    });
    expect(changed(timers[0])).toEqual({
      lurk: true,
      sourceName: OBS,
      excludedUsers: EXCLUDED,
      fishingBot: FISHING_BOT,
    });
  });

  // @spec LB-110
  it("LB-110: asks for the fishing bot account and puts it where it is used", () => {
    expect(
      setup.importQuestions.find((q: any) => q.replaceToken === FISHING_BOT),
    ).toMatchObject({ answer: "" });
    const set = allOf(imported({ [FISHING_BOT]: "examplefishingbot" }))
      .filter(
        (c: any) =>
          c.effects.list[0].parameters.fishingBot === "examplefishingbot",
      )
      .map((c: any) => c.id);
    expect(set.sort()).toEqual(
      [
        event("chat-message").id,
        command("!giveaway").id,
        timers[0].id,
        ...redemptionIds(),
      ].sort(),
    );
    for (const c of allOf(imported())) {
      expect(c.effects.list[0].parameters.fishingBot).toBe("");
    }
  });

  // @spec GEN-001
  it("GEN-001: holds nothing about a person or machine", () => {
    expect(scanText(text)).toEqual([]);
    expect(text).not.toMatch(/createdBy|lastEditBy|createdAt|lastEditAt/);
  });

  // Importing a hotkey would replace the key the streamer chose.
  it("holds no hotkeys", () => {
    expect(setup.components.hotkeys).toEqual([]);
  });
});
