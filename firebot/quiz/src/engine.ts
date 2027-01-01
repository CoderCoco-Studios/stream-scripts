// The quiz: when a round starts, what it asks, and who wins. Everything outside it (chat, Twitch,
// the points history) is reached through `Deps`.
import {
  chooseSource,
  dependsOnChoices,
  matchCategory,
  nearestStars,
  pickOwn,
  type Question,
} from "./choose";
import {
  DEFAULT_SETTINGS,
  MAX_GUESS_SECONDS,
  type Chatter,
  type Deps,
  type QuizData,
  type Settings,
  type Timers,
} from "./model";
import { guessScaled, speedScaled, worth } from "./scoring";
import { isCorrect, letterHint, normalise, shuffledOrder } from "./text";

const MINUTE = 60 * 1000;
const TICK_MS = 10 * 1000;
const WARM_BEFORE_MS = 2 * MINUTE;
const CHAT_WITHIN_MS = 5 * MINUTE;
const LINE_LIMIT = 5;
const CHAT_LIMIT = 500;

// The categories a viewer may name, in one chat message.
function unknownCategory(known: string[]): string {
  if (!known.length) {
    return "I don't know that category, and I have no categories to offer right now.";
  }
  const head = "I don't know that category. Try one of: ";
  const more = ", and more.";
  let list = "";
  let skipped = false;
  for (const [index, name] of known.entries()) {
    const next = list ? `${list}, ${name}` : name;
    if (
      head.length + next.length + (index + 1 < known.length ? more.length : 1) >
      CHAT_LIMIT
    ) {
      // A name too long for the message is passed over; once the list holds something,
      // a full message ends it.
      if (list) {
        return head + list + more;
      }
      skipped = true;
      continue;
    }
    list = next;
  }
  if (!list) {
    return "I don't know that category, and none of the categories I have fits in a chat message.";
  }
  return `${head}${list}${skipped ? more : "."}`;
}
const SERVICE_STARS = [1, 2, 3];

interface Round {
  question: Question;
  startedAt: number;
  order: number[];
  timers: unknown[];
  over: boolean;
  // Set for a one-guess round only.
  guessing?: {
    windowMs: number;
    guessed: Set<string>;
    right: { chatter: Chatter; at: number }[];
  };
}

interface Redemption {
  who: Chatter;
  stars: number;
  category: string;
}

export interface Redeemed {
  userId: string;
  username: string;
  display: string;
  text: string;
  rewardId: string;
}

// How long the guess window is, as viewers read it.
function windowText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds % 60 === 0 && seconds >= 120
    ? `${seconds / 60} minutes`
    : `${seconds} seconds`;
}

const isTrueFalse = (choices: string[]): boolean =>
  choices.length === 2 &&
  choices.every((choice) =>
    ["true", "false"].includes(normalise(choice, false)),
  );

// One message, at most 500 characters: the answer and who got it, fastest first.
function winnersMessage(answer: string, winners: string[]): string {
  const head = `🎉 The answer was: ${answer}. Got it: `;
  const more = ", and more";
  let list = "";
  for (const [index, winner] of winners.entries()) {
    const next = list ? `${list}, ${winner}` : winner;
    const tail = index + 1 < winners.length ? more : "";
    if (head.length + next.length + tail.length > CHAT_LIMIT) {
      return head + list + more;
    }
    list = next;
  }
  return head + list;
}

const starText = (stars: number): string =>
  stars <= 5 ? "★".repeat(stars) : `${stars}★`;

export class Quiz {
  private round: Round | undefined;
  private line: Redemption[] = [];
  private asked = new Set<string>();
  private lastChat = 0;
  private nextAt = 0;
  private warmedFor = -1;
  private live = false;
  private ticker: unknown;
  private starting = false;
  // Changes when the quiz stops, so work still waiting on Firebot or the trivia service does not resume.
  private lifecycle = 0;
  // Answers are checked one at a time, in the order they arrived.
  private checks: Promise<void> = Promise.resolve();

  private readonly timers: Timers;

  constructor(
    readonly data: QuizData,
    private readonly deps: Deps,
  ) {
    this.timers = deps.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (id) =>
        clearInterval(id as ReturnType<typeof setInterval>),
    };
  }

  // @spec QZ-045, QZ-005
  async start(): Promise<void> {
    const lifecycle = this.lifecycle;
    this.deps.setRewardsPaused(false);
    const live = await this.deps.isLive();
    if (lifecycle !== this.lifecycle) {
      return;
    }
    this.live = live;
    this.nextAt = this.deps.now() + this.data.settings.intervalMinutes * MINUTE;
    this.ticker = this.timers.setInterval(() => void this.tick(), TICK_MS);
  }

  // @spec QZ-026
  stop(): void {
    this.lifecycle += 1;
    this.line = [];
    if (this.ticker) {
      this.timers.clearInterval(this.ticker);
    }
    this.ticker = undefined;
    this.round?.timers.forEach((id) => this.timers.clearTimeout(id));
    this.round = undefined;
  }

  // What the page shows of the open round.
  get open(): { question: Question; startedAt: number } | undefined {
    return (
      this.round && {
        question: this.round.question,
        startedAt: this.round.startedAt,
      }
    );
  }

  // A stream starts when it goes live and ends when it goes offline; either way what was asked is forgotten.
  // @spec QZ-029
  onStream(live: boolean): void {
    this.live = live;
    this.asked = new Set();
  }

  // @spec QZ-015, QZ-018, QZ-021
  onChat(chatter: Chatter): void {
    const at = this.deps.now();
    this.lastChat = at;
    const round = this.round;
    if (round?.guessing) {
      this.onGuess(round, chatter, at);
      return;
    }
    if (!round || round.over || !isCorrect(chatter.text, round.question)) {
      return;
    }
    this.checks = this.checks.then(async () => {
      if (this.round !== round || round.over) {
        return;
      }
      if (await this.deps.isBarred(chatter)) {
        return;
      }
      if (this.round !== round || round.over) {
        return;
      }
      this.win(round, chatter, at);
    });
  }

  // A viewer's first message that is one of the options is their one guess.
  // @spec QZ-076, QZ-077, QZ-018
  private onGuess(round: Round, chatter: Chatter, at: number): void {
    const { guessing, question } = round;
    if (
      !guessing ||
      round.over ||
      at - round.startedAt > guessing.windowMs ||
      guessing.guessed.has(chatter.userId)
    ) {
      return;
    }
    const text = normalise(chatter.text, false);
    const picked = question.choices?.find(
      (choice) => normalise(choice, false) === text,
    );
    if (picked === undefined) {
      return;
    }
    guessing.guessed.add(chatter.userId);
    if (!isCorrect(picked, question)) {
      return;
    }
    this.checks = this.checks.then(async () => {
      if (this.round !== round || round.over) {
        return;
      }
      if (await this.deps.isBarred(chatter)) {
        return;
      }
      guessing.right.push({ chatter, at });
    });
  }

  // The quiz never cancels or refunds a redemption: it only reads it.
  // @spec QZ-032, QZ-033, QZ-034, QZ-037, QZ-038, QZ-064, QZ-065, QZ-066, QZ-067, QZ-068
  async onRedemption(redeemed: Redeemed): Promise<void> {
    const reward = this.data.settings.rewards.find(
      ({ id }) => id !== undefined && id === redeemed.rewardId,
    );
    if (!reward) {
      return;
    }
    const note = (outcome: string) =>
      this.deps.note?.(`redemption: ${outcome}`);
    if (!this.data.settings.enabled) {
      return note("quiz turned off, ignored");
    }
    const who: Chatter = { ...redeemed };
    const lifecycle = this.lifecycle;
    const barred = await this.deps.isBarred(who);
    if (lifecycle !== this.lifecycle) {
      return note("quiz stopped, ignored");
    }
    // The streamer may start a round to try the quiz, but still cannot win one.
    if (barred && !this.deps.isStreamer?.(who)) {
      note("account barred, no round started");
      this.deps.say(
        `@${who.display} the bot and excluded accounts can't start a trivia round, ` +
          "so that redeem did nothing.",
      );
      return;
    }
    if (this.data.settings.serviceOn && !this.deps.serviceCategories().length) {
      try {
        await this.deps.loadCategories?.();
      } catch {
        // judged below with what is known
      }
      if (lifecycle !== this.lifecycle) {
        return note("quiz stopped, ignored");
      }
    }
    const known = this.categories();
    const category = matchCategory(redeemed.text, known);
    if (!category) {
      note("category not known, none started");
      this.deps.say(unknownCategory(known));
      return;
    }
    const redemption = { who, stars: reward.stars, category };
    if (this.round || this.starting) {
      if (this.line.length >= LINE_LIMIT) {
        note("line full, refused");
        this.deps.say(
          "The quiz line is full, so that one couldn't join. Try again after this round.",
        );
        return;
      }
      this.line.push(redemption);
      note(`held in line, place ${this.line.length}`);
      this.deps.say(
        `@${who.display} your trivia is waiting for the open round to end, ` +
          `number ${this.line.length} in the line.`,
      );
      return;
    }
    note(`round requested, stars=${reward.stars} category=${category}`);
    await this.begin({ stars: reward.stars, category }, redemption);
  }

  private categories(): string[] {
    const own = this.data.questions.map(({ category }) => category);
    const service = this.data.settings.serviceOn
      ? this.deps.serviceCategories()
      : [];
    return [...new Set([...own, ...service])];
  }

  // Once per round, a couple of minutes ahead, so the check does not wait for
  // the model to load.
  // @spec QZ-074
  private warmUp(): void {
    const localAi = this.data.settings.localAi as
      Settings["localAi"] | undefined;
    if (
      !localAi?.on ||
      !this.deps.warmModel ||
      this.warmedFor === this.nextAt ||
      this.nextAt - this.deps.now() > WARM_BEFORE_MS
    ) {
      return;
    }
    this.warmedFor = this.nextAt;
    void Promise.resolve()
      .then(() => this.deps.warmModel?.())
      .catch(() => undefined);
  }

  // @spec QZ-005, QZ-006, QZ-009
  private async tick(): Promise<void> {
    const { settings } = this.data;
    if (!settings.enabled || !this.live || this.round || this.starting) {
      return;
    }
    if (this.deps.now() < this.nextAt) {
      this.warmUp();
      return;
    }
    if (this.deps.now() - this.lastChat > CHAT_WITHIN_MS) {
      this.nextAt = this.deps.now() + CHAT_WITHIN_MS;
      return;
    }
    await this.begin({});
  }

  // Finds a question and opens the round, or says why not.
  // @spec QZ-002, QZ-027, QZ-031, QZ-035, QZ-036
  private async begin(
    wanted: { stars?: number; category?: string },
    redemption?: Redemption,
  ): Promise<void> {
    if (!this.deps.ready()) {
      this.nextAt =
        this.deps.now() + this.data.settings.intervalMinutes * MINUTE;
      return;
    }
    this.starting = true;
    const lifecycle = this.lifecycle;
    try {
      const found = await this.find(wanted);
      if (lifecycle !== this.lifecycle) {
        return;
      }
      if (!found) {
        if (redemption) {
          this.deps.note?.("redemption: no question found");
        }
        const everyOneAsked =
          this.data.questions.length > 0 || this.data.settings.serviceOn;
        this.deps.say(
          redemption || !everyOneAsked
            ? "I have no question for that right now."
            : "I've asked every question I have this stream, so no more quizzes until the next one.",
        );
        this.nextAt =
          this.deps.now() + this.data.settings.intervalMinutes * MINUTE;
      } else {
        const modelSaysSo = await this.askModel(found.question);
        if (lifecycle !== this.lifecycle) {
          return;
        }
        this.open_(found.question, found.note, modelSaysSo);
      }
    } finally {
      this.starting = false;
    }
    if (lifecycle === this.lifecycle && !this.round) {
      await this.next();
    }
  }

  // Whether the model on this machine says the question needs its options,
  // asked only when the wording check did not already settle it. Any failure
  // counts as no.
  // @spec QZ-070, QZ-071
  private async askModel(question: Question): Promise<boolean> {
    // Data handed in by practice mode may come from before this setting.
    const localAi = this.data.settings.localAi as
      Settings["localAi"] | undefined;
    if (
      !localAi?.on ||
      !this.deps.needsChoices ||
      !question.choices?.length ||
      dependsOnChoices(question.question)
    ) {
      return false;
    }
    try {
      const verdict = await this.deps.needsChoices(question);
      // A missing verdict is reported once by the dependency, not every round.
      if (verdict !== undefined) {
        this.deps.note?.(
          `local AI check: ${verdict ? "options needed" : "stands alone"}`,
        );
      }
      return verdict === true;
    } catch {
      return false;
    }
  }

  private async find(wanted: {
    stars?: number;
    category?: string;
  }): Promise<{ question: Question; note?: string } | undefined> {
    const { settings } = this.data;
    let stars = wanted.stars;
    let note: string | undefined;
    let ownStars: number[] = [];
    if (stars !== undefined) {
      ownStars = this.data.questions
        .filter(
          (q) =>
            !this.asked.has(q.id) &&
            pickOwn([q], { category: wanted.category }, this.asked),
        )
        .map((q) => q.stars);
      const serviceHasCategory =
        wanted.category === undefined ||
        this.deps.serviceCategories().includes(wanted.category);
      const available = [
        ...new Set([
          ...ownStars,
          ...(settings.serviceOn && serviceHasCategory ? SERVICE_STARS : []),
        ]),
      ];
      const nearest = nearestStars(stars, available);
      if (nearest === undefined) {
        return undefined;
      }
      if (nearest !== stars) {
        note = `No ${stars}★ question in ${wanted.category}, so here is a ${nearest}★ one.`;
      }
      stars = nearest;
    }
    const target = { stars, category: wanted.category };
    const ownPick = () => pickOwn(this.data.questions, target, this.asked);
    const serviceOk =
      settings.serviceOn &&
      (stars === undefined || SERVICE_STARS.includes(stars)) &&
      (wanted.category === undefined ||
        this.deps.serviceCategories().includes(wanted.category));
    const source = chooseSource({
      own: !!ownPick(),
      service: serviceOk,
      weight: settings.ownWeight,
      random: this.deps.random,
    });
    const tries =
      source === "own"
        ? ["own", "service"]
        : source === "service"
          ? ["service", "own"]
          : [];
    for (const kind of tries) {
      const question =
        kind === "own"
          ? ownPick()
          : serviceOk
            ? await this.deps.serviceQuestion(target, this.asked)
            : undefined;
      if (question) {
        return { question, note };
      }
    }
    // The service had nothing, so the nearest star level the streamer has a question for will do.
    const asked = wanted.stars;
    const own = asked === undefined ? undefined : nearestStars(asked, ownStars);
    if (asked !== undefined && own !== undefined && own !== stars) {
      const question = pickOwn(
        this.data.questions,
        { stars: own, category: wanted.category },
        this.asked,
      );
      if (question) {
        return {
          question,
          note: `No ${asked}★ question in ${wanted.category}, so here is a ${own}★ one.`,
        };
      }
    }
    return undefined;
  }

  // @spec QZ-008, QZ-010, QZ-014, QZ-044, QZ-060, QZ-061, QZ-070
  private open_(question: Question, note?: string, modelSaysSo = false): void {
    const { settings } = this.data;
    const roundMs = settings.roundMinutes * MINUTE;
    const hintMs = Math.max(1000, settings.hintMinutes * MINUTE);
    const round: Round = {
      question,
      startedAt: this.deps.now(),
      order: shuffledOrder(question.answer, this.deps.random),
      timers: [],
      over: false,
    };
    this.round = round;
    this.asked.add(question.id);
    if (question.source === "own") {
      const own = this.data.questions.find(({ id }) => id === question.id);
      if (own) {
        own.lastAsked = new Date(this.deps.now()).toISOString();
      }
      this.deps.save(this.data);
    }
    this.nextAt = this.deps.now() + settings.intervalMinutes * MINUTE;
    // @spec LOG-008
    this.deps.note?.(
      `round started: stars=${question.stars} category=${question.category} source=${question.source} minutes=${settings.roundMinutes}`,
    );
    this.deps.setRewardsPaused(true);
    if (note) {
      this.deps.say(note);
    }
    this.deps.say(
      `🧠 Trivia ${starText(question.stars)} [${question.category}]: ${question.question}`,
    );
    if (
      question.choices?.length &&
      (isTrueFalse(question.choices) ||
        modelSaysSo ||
        dependsOnChoices(question.question) ||
        Math.ceil(roundMs / hintMs) - 1 < 1)
    ) {
      this.openGuessing(round, question);
      return;
    }
    const levels = Math.max(1, Math.floor(roundMs / hintMs));
    const lastLevel = Math.ceil(roundMs / hintMs) - 1;
    // The options come with the question when it cannot be read without them
    // or when no hint in the round would ever show them.
    const choicesUpFront =
      Boolean(question.choices?.length) &&
      (lastLevel < 1 || modelSaysSo || dependsOnChoices(question.question));
    if (choicesUpFront && question.choices) {
      this.deps.say(`Options: ${question.choices.join(" / ")}`);
    }
    for (let level = 1; level * hintMs < roundMs; level += 1) {
      round.timers.push(
        this.timers.setTimeout(() => {
          if (round.over) {
            return;
          }
          // Options come last and without letters, so nobody can match the
          // first letters against them early in the round.
          if (
            level === lastLevel &&
            !choicesUpFront &&
            question.choices?.length
          ) {
            this.deps.say(
              `💡 Hint ${level}: it is one of ${question.choices.join(" / ")}`,
            );
            return;
          }
          const phrase = question.hints[level - 1];
          this.deps.say(
            `💡 Hint ${level}: ${phrase ?? letterHint(question.answer, round.order, level, levels)}`,
          );
        }, level * hintMs),
      );
    }
    round.timers.push(
      this.timers.setTimeout(() => {
        if (round.over) {
          return;
        }
        this.deps.say(`⏰ Time's up! The answer was: ${question.answer}`);
        this.deps.note?.("round ended: nobody answered in time");
        void this.close(round);
      }, roundMs),
    );
  }

  // The options come with the question, nobody gets a hint, and everyone who
  // guessed right is paid when the window closes.
  // @spec QZ-075, QZ-076, QZ-077, QZ-078, QZ-079
  private openGuessing(round: Round, question: Question): void {
    const windowMs =
      Math.min(
        this.data.settings.guessSeconds ?? DEFAULT_SETTINGS.guessSeconds,
        MAX_GUESS_SECONDS,
      ) * 1000;
    round.guessing = { windowMs, guessed: new Set(), right: [] };
    this.deps.say(
      `Options: ${question.choices?.join(" / ")}. One guess each, answers open for ${windowText(windowMs)}.`,
    );
    round.timers.push(
      this.timers.setTimeout(() => void this.closeGuessing(round), windowMs),
    );
  }

  // @spec QZ-078, QZ-079, QZ-024, QZ-025, QZ-059
  private async closeGuessing(round: Round): Promise<void> {
    const { guessing, question } = round;
    if (!guessing || round.over) {
      return;
    }
    // Answers still being checked count, including ones queued while waiting.
    let waiting: Promise<void>;
    do {
      waiting = this.checks;
      await waiting;
    } while (waiting !== this.checks);
    if (this.round !== round || round.over) {
      return;
    }
    round.over = true;
    const worthOf = worth(question.stars, this.data.settings.worth);
    const paid = guessing.right
      .map(({ chatter, at }) => {
        const elapsed = Math.max(0, at - round.startedAt);
        return {
          chatter,
          elapsed,
          points: guessScaled(worthOf, elapsed, guessing.windowMs),
        };
      })
      .sort((a, b) => a.elapsed - b.elapsed);
    for (const { chatter, elapsed, points } of paid) {
      const saved = this.deps.award(
        { userId: chatter.userId, user: chatter.display },
        points,
        {
          type: "quiz",
          stars: question.stars,
          category: question.category,
          source: question.source,
          seconds: Math.round(elapsed / 1000),
        },
      );
      if (!saved) {
        this.deps.log("a quiz win could not be recorded in the points history");
      }
    }
    this.deps.note?.(
      `round ended: one-guess, ${guessing.guessed.size} guessed, ${paid.length} right`,
    );
    if (paid.length) {
      const at = new Date(this.deps.now()).toISOString();
      this.data.winners = [
        ...paid.map(({ chatter, points }) => ({
          user: chatter.display,
          points,
          stars: question.stars,
          at,
        })),
        ...this.data.winners,
      ].slice(0, 10);
      this.deps.save(this.data);
      this.deps.say(
        winnersMessage(
          question.answer,
          paid.map(({ chatter, points }) => `${chatter.display} (+${points})`),
        ),
      );
    } else {
      this.deps.say(`⏰ Nobody got it. The answer was: ${question.answer}`);
    }
    void this.close(round);
  }

  // @spec QZ-020, QZ-022, QZ-023, QZ-024, QZ-025
  private win(round: Round, chatter: Chatter, at: number): void {
    const { question } = round;
    const elapsed = Math.max(0, at - round.startedAt);
    const points = speedScaled(
      worth(question.stars, this.data.settings.worth),
      elapsed,
      this.data.settings.roundMinutes * MINUTE,
    );
    round.over = true;
    const saved = this.deps.award(
      { userId: chatter.userId, user: chatter.display },
      points,
      {
        type: "quiz",
        stars: question.stars,
        category: question.category,
        source: question.source,
        seconds: Math.round(elapsed / 1000),
      },
    );
    if (!saved) {
      this.deps.log("a quiz win could not be recorded in the points history");
    }
    // @spec LOG-008, QZ-059
    this.deps.note?.(`round ended: answered in ${Math.round(elapsed / 1000)}s`);
    this.data.winners = [
      {
        user: chatter.display,
        points,
        stars: question.stars,
        at: new Date(this.deps.now()).toISOString(),
      },
      ...this.data.winners,
    ].slice(0, 10);
    this.deps.save(this.data);
    this.deps.say(
      `🎉 ${chatter.display} got it in ${Math.round(elapsed / 1000)}s and wins ${points} points! The answer was: ${question.answer}`,
    );
    void this.close(round);
  }

  private async close(round: Round): Promise<void> {
    round.over = true;
    round.timers.forEach((id) => this.timers.clearTimeout(id));
    if (this.round !== round) {
      return;
    }
    this.round = undefined;
    this.deps.setRewardsPaused(false);
    await this.next();
  }

  // The next redemption waiting, if any.
  private async next(): Promise<void> {
    const waiting = this.line.shift();
    if (waiting) {
      await this.begin(
        { stars: waiting.stars, category: waiting.category },
        waiting,
      );
    }
  }
}
