// The Quiz section: the open round, last winners, the streamer's questions, the settings and the rewards.
// @spec WUI-012, WUI-013, WUI-014, WUI-016, WUI-017, WUI-024, WUI-027
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  QUIZ,
  type QuizPageData,
  type QuizQuestion,
  type QuizSettings,
} from "./api";
import { Card } from "./components/card";
import { Button, Check, Input, Label, Textarea } from "./components/form";
import { cn } from "./lib";

const REFRESH_MS = 10_000;
const stars = (n: number) => (n <= 5 ? "★".repeat(n) : `${n}★`);

// A change goes to the server as a form, as Firebot's web server parses; it answers the new page data.
async function send(
  route: string,
  fields: Record<string, string>,
): Promise<QuizPageData> {
  const response = await fetch(`${QUIZ}/${route}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as QuizPageData & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(body.error ?? "That change could not be saved.");
  }
  return body;
}

type Save = (route: string, fields: Record<string, string>) => Promise<boolean>;

function Heading({ children }: { children: string }) {
  return <h2 className="mb-3 text-lg font-semibold">{children}</h2>;
}

function QuestionForm({
  question,
  save,
  done,
  cancel,
}: {
  question?: QuizQuestion;
  save: Save;
  done: () => void;
  cancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({
    question: question?.question ?? "",
    answer: question?.answer ?? "",
    extra: question?.extra.join("\n") ?? "",
    hints: question?.hints.join("\n") ?? "",
    category: question?.category ?? "",
    stars: String(question?.stars ?? 1),
    quote: question?.quote ?? false,
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [key]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const ok = await save("question", {
        ...(question ? { id: question.id } : {}),
        ...v,
        quote: v.quote ? "on" : "",
      });
      if (ok) {
        if (!question) {
          setV({
            ...v,
            question: "",
            answer: "",
            extra: "",
            hints: "",
          });
        }
        done();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <Label htmlFor="q">Question</Label>
      <Input id="q" value={v.question} onChange={set("question")} required />
      <Label htmlFor="a">Answer</Label>
      <Input id="a" value={v.answer} onChange={set("answer")} required />
      <Label htmlFor="x">Other accepted answers (one per line)</Label>
      <Textarea id="x" value={v.extra} onChange={set("extra")} />
      <Label htmlFor="h">
        Hint phrases, in order (one per line; letters are used when there are
        none)
      </Label>
      <Textarea id="h" value={v.hints} onChange={set("hints")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="c">Category</Label>
          <Input
            id="c"
            value={v.category}
            onChange={set("category")}
            required
          />
        </div>
        <div>
          <Label htmlFor="s">Stars</Label>
          <Input
            id="s"
            type="number"
            min={1}
            step={1}
            value={v.stars}
            onChange={set("stars")}
            required
          />
        </div>
      </div>
      <Check
        label="The answer is a quote: spelling must be exact"
        checked={v.quote}
        onChange={(e) => setV({ ...v, quote: e.target.checked })}
      />
      <div className="mt-4 flex gap-2">
        <Button type="submit" disabled={busy}>
          {question ? "Save question" : "Add question"}
        </Button>
        {question && (
          <Button type="button" variant="quiet" onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function SettingsForm({
  settings,
  save,
}: {
  settings: QuizSettings;
  save: Save;
}) {
  const [v, setV] = useState({
    enabled: settings.enabled,
    serviceOn: settings.serviceOn,
    localAiOn: settings.localAi.on,
    localAiModel: settings.localAi.model,
    localAiAddress: settings.localAi.address,
    intervalMinutes: String(settings.intervalMinutes),
    roundMinutes: String(settings.roundMinutes),
    hintMinutes: String(settings.hintMinutes),
    guessSeconds: String(settings.guessSeconds),
    ownWeight: String(settings.ownWeight),
    worth: Object.entries(settings.worth)
      .map(([s, p]) => `${s}=${p}`)
      .join("\n"),
    excluded: settings.excluded.join(", "),
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [key]: e.target.value });
  const number = (
    key:
      | "intervalMinutes"
      | "roundMinutes"
      | "hintMinutes"
      | "guessSeconds"
      | "ownWeight",
    label: string,
    min: number,
  ) => (
    <div>
      <Label htmlFor={key}>{label}</Label>
      <Input
        id={key}
        type="number"
        min={min}
        step="any"
        value={v[key]}
        onChange={set(key)}
      />
    </div>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save("settings", {
          ...v,
          enabled: v.enabled ? "on" : "",
          serviceOn: v.serviceOn ? "on" : "",
          localAiOn: v.localAiOn ? "on" : "",
        });
      }}
    >
      <Check
        label="The quiz is on"
        checked={v.enabled}
        onChange={(e) => setV({ ...v, enabled: e.target.checked })}
      />
      <Check
        label="Use the trivia service (Open Trivia Database) as well as your own questions"
        checked={v.serviceOn}
        onChange={(e) => setV({ ...v, serviceOn: e.target.checked })}
      />
      <Check
        label="Ask a small AI model on this computer (through Ollama) which trivia questions need their options posted"
        checked={v.localAiOn}
        onChange={(e) => setV({ ...v, localAiOn: e.target.checked })}
      />
      {v.localAiOn && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="localAiModel">Model name</Label>
            <Input
              id="localAiModel"
              value={v.localAiModel}
              onChange={set("localAiModel")}
            />
          </div>
          <div>
            <Label htmlFor="localAiAddress">
              Ollama address (on this computer)
            </Label>
            <Input
              id="localAiAddress"
              value={v.localAiAddress}
              onChange={set("localAiAddress")}
            />
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {number("intervalMinutes", "Minutes between questions", 1)}
        {number("roundMinutes", "Round length in minutes", 1)}
        {number("hintMinutes", "Minutes between hints", 0.1)}
        {number(
          "guessSeconds",
          "Seconds to guess in a true/false or pick-one question",
          5,
        )}
        {number("ownWeight", "Your questions are this many times as likely", 0)}
      </div>
      <Label htmlFor="worth">
        Worth of a star level, where it is not 1,000 for each star
        (stars=points, one per line)
      </Label>
      <Textarea id="worth" value={v.worth} onChange={set("worth")} />
      <Label htmlFor="excluded">
        Accounts that cannot win or start a quiz (usernames, separated by
        commas)
      </Label>
      <Input id="excluded" value={v.excluded} onChange={set("excluded")} />
      <Button type="submit" className="mt-4">
        Save settings
      </Button>
    </form>
  );
}

function RewardForm({ save }: { save: Save }) {
  const [v, setV] = useState({ name: "", cost: "", stars: "1" });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [key]: e.target.value });
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) {
          return;
        }
        setBusy(true);
        try {
          if (await save("reward", v)) {
            setV({ name: "", cost: "", stars: "1" });
          }
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="rn">Name</Label>
          <Input id="rn" value={v.name} onChange={set("name")} required />
        </div>
        <div>
          <Label htmlFor="rc">Cost in channel points</Label>
          <Input
            id="rc"
            type="number"
            min={1}
            step={1}
            value={v.cost}
            onChange={set("cost")}
            required
          />
        </div>
        <div>
          <Label htmlFor="rs">Stars it buys</Label>
          <Input
            id="rs"
            type="number"
            min={1}
            step={1}
            value={v.stars}
            onChange={set("stars")}
            required
          />
        </div>
      </div>
      <Button type="submit" className="mt-4" disabled={busy}>
        Create reward
      </Button>
    </form>
  );
}

export function Quiz({ active }: { active: boolean }) {
  const [data, setData] = useState<QuizPageData | undefined>();
  const [stale, setStale] = useState(false);
  // The quiz script answers nothing when it is not installed or not running; Firebot then answers 404.
  const [missing, setMissing] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [editing, setEditing] = useState<string | undefined>();

  // Each read and each saved change takes a number; an answer is used only while it is still the newest.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const response = await fetch(`${QUIZ}/data`, { cache: "no-store" });
      if (response.status === 404) {
        if (mine === latest.current) {
          setMissing(true);
          setStale(true);
        }
        return;
      }
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      const next = (await response.json()) as QuizPageData;
      if (mine !== latest.current) {
        return;
      }
      setData(next);
      setMissing(false);
      setStale(false);
    } catch {
      if (mine === latest.current) {
        setStale(true);
      }
    }
  }, []);

  // Only the open section reads its data.
  useEffect(() => {
    if (!active) {
      return;
    }
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, active]);

  // Changes are sent one at a time, so each answer is shown before the next change starts and an older answer never replaces a newer one.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const save: Save = (route, fields) => {
    const run = queue.current.then(async () => {
      try {
        const next = await send(route, fields);
        latest.current += 1; // a read that started before this change must not undo it
        setData(next);
        setProblem(undefined);
        return true;
      } catch (error) {
        setProblem(
          error instanceof Error
            ? error.message
            : "That change could not be saved.",
        );
        return false;
      }
    });
    queue.current = run;
    return run;
  };

  // @spec WUI-027
  if (missing && !data) {
    return (
      <main className="mx-auto max-w-4xl p-6 sm:p-10">
        <h1 className="mb-3 text-4xl font-bold">Quiz</h1>
        <Card className="p-6" role="status">
          <p className="font-semibold">
            The quiz is not installed or not running.
          </p>
          <p className="mt-1 text-sm text-muted">
            Install the Quiz script from the setup guide and restart Firebot.
            The other sections work without it.
          </p>
        </Card>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="p-10 text-muted">
        {stale
          ? "The quiz could not be read. Trying again shortly."
          : "Loading…"}
      </main>
    );
  }
  const editingQuestion = data.questions.find((q) => q.id === editing);
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 p-6 sm:p-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-4xl font-bold">Quiz</h1>
        <span
          className={cn(
            "flex items-center gap-2 text-sm",
            stale ? "text-gold" : "text-muted",
          )}
          role="status"
        >
          <span
            className={cn("size-2 rounded-full", stale ? "bg-gold" : "bg-live")}
          />
          {stale ? "Out of date. Trying again…" : "Live"}
        </span>
      </header>
      {missing && (
        <div
          role="status"
          className="rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm"
        >
          The quiz is not installed or not running, so what is shown may be out
          of date and changes cannot be saved.
        </div>
      )}
      {problem && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/60 bg-red-500/10 px-4 py-3 text-sm"
        >
          {problem}
        </div>
      )}

      <Card className="p-5">
        <Heading>Right now</Heading>
        {data.open ? (
          <p>
            <span className="text-gold">{stars(data.open.stars)}</span> [
            {data.open.category}] {data.open.question}
            <br />
            <span className="text-sm text-muted">
              Answer: {data.open.answer}
            </span>
          </p>
        ) : (
          <p className="text-muted">No round is open.</p>
        )}
        <h3 className="mb-2 mt-5 font-semibold">Last winners</h3>
        {data.winners.length ? (
          <ul className="divide-y divide-line text-sm">
            {data.winners.map((w, i) => (
              <li key={i} className="flex justify-between py-2">
                <span>{w.user}</span>
                <span className="text-muted">
                  {w.points.toLocaleString("en-US")} points ·{" "}
                  <span className="text-gold">{stars(w.stars)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">No winners yet.</p>
        )}
      </Card>

      <Card className="p-5">
        <Heading>
          {editingQuestion ? "Edit question" : "Add a question"}
        </Heading>
        <QuestionForm
          key={editingQuestion?.id ?? "new"}
          question={editingQuestion}
          save={save}
          done={() =>
            editingQuestion &&
            setEditing((current) =>
              current === editingQuestion.id ? undefined : current,
            )
          }
          cancel={() => setEditing(undefined)}
        />
      </Card>

      <Card className="p-5">
        <Heading>Your questions</Heading>
        {data.questions.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-lg text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2">Question</th>
                  <th>Answer</th>
                  <th>Category</th>
                  <th>Stars</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.questions.map((q) => (
                  <tr key={q.id} className="border-t border-line align-top">
                    <td className="py-2 pr-2">{q.question}</td>
                    <td className="pr-2">{q.answer}</td>
                    <td className="pr-2">{q.category}</td>
                    <td className="whitespace-nowrap pr-2 text-gold">
                      {stars(q.stars)}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <Button
                        variant="quiet"
                        className="mr-2 px-3 py-1"
                        onClick={() => setEditing(q.id)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="quiet"
                        className="px-3 py-1"
                        onClick={() =>
                          void save("question-delete", { id: q.id })
                        }
                      >
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted">
            No questions of your own yet. Until you add some, questions come
            from the trivia service.
          </p>
        )}
      </Card>

      <Card className="p-5">
        <Heading>Settings</Heading>
        <SettingsForm
          key={JSON.stringify({ ...data.settings, rewards: undefined })}
          settings={data.settings}
          save={save}
        />
      </Card>

      <Card className="p-5">
        <Heading>Quiz rewards</Heading>
        <p className="mb-3 text-sm text-muted">
          Each one is a channel point reward the quiz makes for you. The viewer
          types a category.
        </p>
        {data.settings.rewards.length > 0 && (
          <table className="mb-4 w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2">Name</th>
                <th>Cost</th>
                <th>Stars</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.settings.rewards.map((r) => (
                <tr key={r.key} className="border-t border-line">
                  <td className="py-2">{r.name}</td>
                  <td>{r.cost.toLocaleString("en-US")}</td>
                  <td className="text-gold">{stars(r.stars)}</td>
                  <td className="text-right">
                    <Button
                      variant="quiet"
                      className="px-3 py-1"
                      onClick={() => void save("reward-delete", { key: r.key })}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <RewardForm save={save} />
      </Card>
    </main>
  );
}
