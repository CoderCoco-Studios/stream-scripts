// The Practice section: a pretend stream for trying the leaderboard, the `First?` reward and the quiz with
// no stream running. Everything here is practice: its points go to a list of their own.
// @spec PRC-036, PRC-037, PRC-038, PRC-039
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  LEADERBOARD,
  type PracticeAnswer,
  type PracticeResult,
  type PracticeState,
  type StandingsData,
} from "./api";
import { Card } from "./components/card";
import { Button, Input, Label } from "./components/form";
import { cn } from "./lib";
import {
  actionBody,
  clockText,
  MINUTE_CHOICES,
  resultText,
} from "./practice-lib";
import { Table } from "./standings";

export function Practice({ active }: { active: boolean }) {
  const [state, setState] = useState<PracticeState | undefined>();
  const [standings, setStandings] = useState<StandingsData | undefined>();
  const [result, setResult] = useState<PracticeResult | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [as, setAs] = useState("");
  const [text, setText] = useState("");
  const [newName, setNewName] = useState("");
  const [rewardId, setRewardId] = useState("");
  const [category, setCategory] = useState("");
  const [wiping, setWiping] = useState(false);
  const [read, setRead] = useState(false);
  const [failedRead, setFailedRead] = useState(false);
  const acted = useRef(false);

  const apply = useCallback((answer: PracticeAnswer) => {
    setState(answer.active ? answer.state : undefined);
    if (!answer.active) {
      setStandings(undefined);
    }
    setAs((current) =>
      answer.state?.viewers.some(({ name }) => name === current)
        ? current
        : (answer.state?.viewers[0]?.name ?? ""),
    );
  }, []);

  const loadStandings = useCallback(async () => {
    try {
      const response = await fetch(`${LEADERBOARD}/practice-standings`, {
        cache: "no-store",
      });
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as StandingsData & {
        active?: boolean;
      };
      setStandings(body.active === false ? undefined : body);
    } catch {
      // The standings are shown again after the next action.
    }
  }, []);

  // Read when the section is first opened.
  useEffect(() => {
    if (!active || read || failedRead) {
      return;
    }
    setRead(true);
    acted.current = false;
    setProblem(undefined);
    fetch(`${LEADERBOARD}/practice`, { cache: "no-store" })
      .then((response) =>
        response.ok
          ? (response.json() as Promise<PracticeAnswer>)
          : Promise.reject(new Error(String(response.status))),
      )
      .then((answer) => {
        // An action the streamer took while this read was out is newer than the read.
        if (acted.current) {
          return;
        }
        apply(answer);
        if (answer.active) {
          void loadStandings();
        }
      })
      .catch(() => {
        // Stays settled: reading again waits for the streamer to ask.
        setFailedRead(true);
        setProblem("Practice could not be read.");
      });
  }, [active, read, failedRead, apply, loadStandings]);

  const send = async (
    action: string,
    fields: Record<string, string | number | undefined> = {},
  ): Promise<boolean> => {
    if (busy) {
      return false;
    }
    acted.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      const response = await fetch(`${LEADERBOARD}/practice`, {
        method: "POST",
        body: actionBody(action, fields),
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as PracticeAnswer;
      if (!response.ok) {
        throw new Error(body.error ?? "That did not work.");
      }
      setResult(body.result);
      apply(body);
      if (body.active) {
        await loadStandings();
      }
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That did not work.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submitChat = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      return;
    }
    const sentText = text;
    // Only what was sent is cleared; text typed while the send was out stays.
    void send("chat", { viewer: as, text: sentText }).then(
      (sent) => sent && setText((now) => (now === sentText ? "" : now)),
    );
  };
  const addViewer = (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) {
      return;
    }
    const sentName = newName;
    void send("add-viewer", { name: sentName }).then(
      (sent) => sent && setNewName((now) => (now === sentName ? "" : now)),
    );
  };

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6 sm:p-10">
      <header>
        <h1 className="text-4xl font-bold">Practice</h1>
      </header>
      <div
        className="rounded-2xl border border-gold bg-panel p-4 text-sm"
        role="note"
      >
        <strong className="text-gold">Practice mode.</strong> Nothing here is
        real. Points go to a practice list, not your standings, and nothing is
        sent to Twitch. A reward appearing on your Twitch channel still needs a
        live stream, or the Show button in Settings.
      </div>
      {problem && (
        <p className="text-sm text-gold" role="status">
          {problem}
          {failedRead && (
            <Button
              className="ml-3"
              variant="quiet"
              onClick={() => {
                setFailedRead(false);
                setRead(false);
              }}
            >
              Try again
            </Button>
          )}
        </p>
      )}
      {!state ? (
        <Card className="max-w-xl p-6">
          <p className="mb-4 text-sm text-muted">
            Start practice to get a pretend stream with made-up viewers. You can
            chat as them, redeem the First? reward, answer quiz questions and
            move a pretend clock forward.
          </p>
          <Button disabled={busy} onClick={() => void send("begin")}>
            Start practice
          </Button>
        </Card>
      ) : (
        <>
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <span
              className={cn(
                "flex items-center gap-2 text-sm",
                state.live ? "text-inherit" : "text-muted",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  state.live ? "bg-live" : "bg-line",
                )}
              />
              {state.live ? "Live" : "Offline"} · pretend time{" "}
              {clockText(state.time)}
            </span>
            {state.live ? (
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => void send("end-stream")}
              >
                End stream
              </Button>
            ) : (
              <Button disabled={busy} onClick={() => void send("start-stream")}>
                Start stream
              </Button>
            )}
            <span className="ml-2 text-sm text-muted">Move the clock</span>
            {MINUTE_CHOICES.map((minutes) => (
              <Button
                key={minutes}
                variant="quiet"
                disabled={busy}
                onClick={() => void send("advance", { minutes })}
              >
                +{minutes} min
              </Button>
            ))}
            <span className="ml-auto flex items-center gap-2">
              {wiping ? (
                <>
                  <span className="text-sm text-gold">
                    Delete all practice points?
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void send("wipe").then(() => setWiping(false))
                    }
                  >
                    Yes, wipe
                  </Button>
                  <Button variant="quiet" onClick={() => setWiping(false)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => setWiping(true)}
                  >
                    Wipe
                  </Button>
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => void send("end")}
                  >
                    End practice
                  </Button>
                </>
              )}
            </span>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-3 text-lg font-semibold">Viewers</h2>
              <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto text-sm">
                {state.viewers.map((viewer) => (
                  <li key={viewer.name} className="flex items-center gap-3">
                    <label className="flex flex-1 items-center gap-2">
                      <input
                        type="radio"
                        name="act-as"
                        className="accent-gold"
                        checked={as === viewer.name}
                        onChange={() => setAs(viewer.name)}
                      />
                      {viewer.name}
                    </label>
                    <label className="flex items-center gap-1 text-muted">
                      <input
                        type="checkbox"
                        className="accent-gold"
                        checked={viewer.lurking}
                        disabled={busy || !state.live}
                        onChange={(e) =>
                          void send("lurk", {
                            viewers: state.viewers
                              .filter((v) =>
                                v.name === viewer.name
                                  ? e.target.checked
                                  : v.lurking,
                              )
                              .map((v) => v.name)
                              .join(","),
                          })
                        }
                      />
                      lurking
                    </label>
                    <label className="flex items-center gap-1 text-muted">
                      <input
                        type="checkbox"
                        className="accent-gold"
                        checked={viewer.bot}
                        disabled={busy}
                        onChange={(e) =>
                          void send("mark-bot", {
                            viewer: viewer.name,
                            bot: String(e.target.checked),
                          })
                        }
                      />
                      Known Bot
                    </label>
                    <button
                      type="button"
                      className="text-muted hover:text-inherit"
                      aria-label={`Remove ${viewer.name}`}
                      disabled={busy}
                      onClick={() =>
                        void send("remove-viewer", { viewer: viewer.name })
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <form className="mt-3 flex gap-2" onSubmit={addViewer}>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Add a viewer"
                  aria-label="Add a viewer"
                  maxLength={25}
                />
                <Button type="submit" variant="quiet" disabled={busy}>
                  Add
                </Button>
              </form>
            </Card>

            <Card className="p-5">
              <h2 className="mb-3 text-lg font-semibold">Act as {as || "…"}</h2>
              <form className="flex gap-2" onSubmit={submitChat}>
                <Input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Send a chat message"
                  aria-label="Chat message"
                  maxLength={500}
                />
                <Button type="submit" disabled={busy || !as || !state.live}>
                  Chat
                </Button>
              </form>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  variant="quiet"
                  disabled={busy || !as || !state.live}
                  onClick={() => void send("redeem", { viewer: as })}
                >
                  Redeem {state.reward.title}
                </Button>
                {resultText(result) && (
                  <span
                    className={cn(
                      "text-sm",
                      result?.ok ? "text-muted" : "text-gold",
                    )}
                    role="status"
                  >
                    {resultText(result)}
                  </span>
                )}
              </div>
              {state.quiz && (
                <div className="mt-4 border-t border-line pt-3">
                  <Label htmlFor="quiz-reward" className="mt-0">
                    Quiz reward
                  </Label>
                  <div className="flex gap-2">
                    <select
                      id="quiz-reward"
                      className="w-full rounded-lg border border-line bg-ground px-3 py-2 text-sm"
                      value={rewardId}
                      onChange={(e) => setRewardId(e.target.value)}
                    >
                      <option value="">Choose a reward</option>
                      {state.quiz.rewards.map((reward) => (
                        <option key={reward.id} value={reward.id}>
                          {reward.name} ({reward.stars}★)
                        </option>
                      ))}
                    </select>
                    <Input
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Category"
                      aria-label="Quiz category"
                    />
                    <Button
                      variant="quiet"
                      disabled={busy || !as || !rewardId || !state.live}
                      onClick={() =>
                        void send("redeem-quiz", {
                          viewer: as,
                          reward: rewardId,
                          text: category,
                        })
                      }
                    >
                      Redeem
                    </Button>
                  </div>
                  {state.quiz.open && (
                    <p className="mt-2 text-sm text-muted">
                      Open question ({state.quiz.open.stars}★,{" "}
                      {state.quiz.open.category}): {state.quiz.open.question}.
                      Answer it by chatting.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-4 border-t border-line pt-3 text-sm">
                <h3 className="font-semibold">
                  {state.reward.title} · {state.reward.cost} points ·{" "}
                  {state.reward.taken.length} of {state.reward.places} places
                  taken
                </h3>
                {!state.reward.enabled && (
                  <p className="text-muted">
                    Switched off in Settings; practice still shows how it would
                    run.
                  </p>
                )}
                <ol className="mt-1 list-inside list-decimal text-muted">
                  {state.reward.taken.map((entry) => (
                    <li key={entry.place}>
                      {entry.name}: {entry.points} points
                    </li>
                  ))}
                </ol>
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <h2 className="mb-3 text-lg font-semibold">Practice chat</h2>
            <ol
              className="flex max-h-72 flex-col gap-1 overflow-y-auto text-sm"
              aria-label="Practice chat"
            >
              {state.chat.length === 0 && (
                <li className="text-muted">Nothing yet.</li>
              )}
              {state.chat.map((line, i) => (
                <li key={i}>
                  <span className="mr-2 text-muted">{clockText(line.at)}</span>
                  <span
                    className={cn(
                      "mr-2 font-semibold",
                      line.from === "bot" && "text-gold",
                    )}
                  >
                    {line.from}
                  </span>
                  {line.text}
                </li>
              ))}
            </ol>
          </Card>

          <section>
            <h2 className="mb-3 text-lg font-semibold">Practice standings</h2>
            {standings && standings.allTime.rows.length > 0 ? (
              <Table period={standings.allTime} />
            ) : (
              <Card className="p-6 text-muted">No practice points yet.</Card>
            )}
          </section>
        </>
      )}
    </main>
  );
}
