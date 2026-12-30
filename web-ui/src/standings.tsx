// The Standings and Settings sections: the top of the board as podium cards and a table of everyone, and the
// placement reward's settings.
// @spec WUI-012, WUI-013, WUI-014, WUI-015, WUI-016, WUI-019, WUI-020, WUI-024, WUI-031, WUI-032, WUI-033, WUI-034
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  LEADERBOARD,
  type Period,
  type PlacementSettings,
  type Row,
  type StandingsData,
} from "./api";
import { Card } from "./components/card";
import { Button, Check, Input, Label } from "./components/form";
import { Tabs, TabsList, TabsTrigger } from "./components/tabs";
import { cn } from "./lib";

const REFRESH_MS = 10_000;
const MEDALS = [
  "text-gold border-gold",
  "text-silver border-line",
  "text-bronze border-line",
];
// The last column keeps the space the first one has on the other side of the card.
const PLACE_END = "last:pr-5";
const fmt = (n: number) => n.toLocaleString("en-US");

function Podium({ rows }: { rows: Row[] }) {
  const best = Math.max(1, rows[0]?.score ?? 1);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {rows.slice(0, 3).map((row, i) => (
        <Card
          key={`${i}-${row.name}`}
          className={cn("flex flex-col gap-3 p-5", i === 0 && "border-gold")}
        >
          <span
            className={cn(
              "flex size-8 items-center justify-center rounded-full border-2 text-sm font-bold",
              MEDALS[i],
            )}
          >
            {i + 1}
          </span>
          <div className="truncate text-2xl font-bold">{row.name}</div>
          <div
            className={cn(
              "text-4xl font-semibold tabular-nums",
              MEDALS[i].split(" ")[0],
            )}
          >
            {fmt(row.score)}
          </div>
          <div className="h-1.5 rounded bg-line">
            <div
              className={cn(
                "h-full rounded bg-current",
                MEDALS[i].split(" ")[0],
              )}
              style={{ width: `${Math.round((row.score / best) * 100)}%` }}
            />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function Table({ period, limit }: { period: Period; limit?: number }) {
  const rows = limit ? period.rows.slice(0, limit) : period.rows;
  const showPlaces = !limit;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-xl border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="px-5 py-4 font-medium">Rank</th>
            <th className="px-2 py-4 font-medium">Viewer</th>
            <th className="px-2 py-4 text-right font-medium last:pr-5">
              Points
            </th>
            {!limit &&
              period.titles.map((t) => (
                <th key={t} className="px-2 py-4 text-right font-medium">
                  {t}
                </th>
              ))}
            {showPlaces &&
              ["1st", "2nd", "3rd"].map((t) => (
                <th
                  key={t}
                  className={cn(
                    "w-14 px-2 py-4 text-right font-medium",
                    PLACE_END,
                  )}
                >
                  {t}
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${i}-${row.name}`} className="border-t border-line">
              <td className="px-5 py-3 tabular-nums text-muted">{i + 1}</td>
              <td className="px-2 py-3 font-medium">{row.name}</td>
              <td className="px-2 py-3 text-right font-semibold tabular-nums last:pr-5">
                {fmt(row.score)}
              </td>
              {!limit &&
                row.columns.map((n, c) => (
                  <td
                    key={c}
                    className="px-2 py-3 text-right tabular-nums text-muted"
                  >
                    {fmt(n)}
                  </td>
                ))}
              {showPlaces &&
                row.places.map((n, c) => (
                  <td
                    key={c}
                    className={cn(
                      "w-14 px-2 py-3 text-right tabular-nums text-muted",
                      PLACE_END,
                    )}
                  >
                    {n}
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

// The placement reward's settings: read from the `placement` route and saved back to it as a form.
// @spec WUI-019, WUI-020
export function Settings({ active }: { active: boolean }) {
  const [saved, setSaved] = useState<PlacementSettings | undefined>();
  const [form, setForm] = useState({
    enabled: false,
    title: "",
    cost: "",
    places: "",
  });
  const [message, setMessage] = useState<
    { error: boolean; text: string } | undefined
  >();
  const [busy, setBusy] = useState(false);

  const show = (next: PlacementSettings) => {
    setSaved(next);
    setForm({
      enabled: next.enabled,
      title: next.title,
      cost: String(next.cost),
      places: String(next.places),
    });
  };
  // Read when the section is opened and nothing has been read yet, so what a person has typed is kept. A failed read is
  // tried again the next time the section is opened, not at once.
  const read = useRef(false);
  useEffect(() => {
    if (!active || read.current) {
      return;
    }
    read.current = true;
    fetch(`${LEADERBOARD}/placement`, { cache: "no-store" })
      .then((response) =>
        response.ok
          ? (response.json() as Promise<PlacementSettings>)
          : Promise.reject(new Error(String(response.status))),
      )
      .then((next) => {
        show(next);
        setMessage(undefined);
      })
      .catch(() => {
        read.current = false;
        setMessage({ error: true, text: "The settings could not be read." });
      });
  }, [active]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch(`${LEADERBOARD}/placement`, {
        method: "POST",
        body: new URLSearchParams({
          enabled: form.enabled ? "on" : "",
          title: form.title,
          cost: form.cost,
          places: form.places,
        }),
        cache: "no-store",
      });
      const body = (await response
        .json()
        .catch(() => ({}))) as PlacementSettings & { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? "The settings could not be saved.");
      }
      show(body);
      setMessage({ error: false, text: "Saved." });
    } catch (error) {
      setMessage({
        error: true,
        text:
          error instanceof Error
            ? error.message
            : "The settings could not be saved.",
      });
    } finally {
      setBusy(false);
    }
  };

  // Shows or hides the real reward whatever the stream's state.
  // @spec PRC-054
  const preview = async (showIt: boolean) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await fetch(`${LEADERBOARD}/placement-preview`, {
        method: "POST",
        body: new URLSearchParams({ show: String(showIt) }),
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(body.error ?? "Twitch could not be asked.");
      }
      setMessage({
        error: false,
        text: showIt
          ? "Asking Twitch to show the reward."
          : "Asking Twitch to hide the reward.",
      });
    } catch (error) {
      setMessage({
        error: true,
        text:
          error instanceof Error ? error.message : "Twitch could not be asked.",
      });
    } finally {
      setBusy(false);
    }
  };

  // Clearing needs a second press, after the warning says what goes.
  // @spec WUI-033, WUI-034
  const [asking, setAsking] = useState(false);
  const [cleared, setCleared] = useState<
    { error: boolean; text: string } | undefined
  >();
  // Focus moves to Cancel when the question opens and back to the opening button when it closes.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) {
      cancelRef.current?.focus();
    } else if (wasAsking.current) {
      openRef.current?.focus();
    }
    wasAsking.current = asking;
  }, [asking]);
  const clear = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setCleared(undefined);
    try {
      const response = await fetch(`${LEADERBOARD}/clear`, {
        method: "POST",
        body: new URLSearchParams({ confirm: "clear" }),
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as {
        removed?: number;
        copy?: string;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(body.error ?? "The leaderboard could not be cleared.");
      }
      setCleared({
        error: false,
        text: `Cleared ${fmt(body.removed ?? 0)} records. A copy was saved as ${body.copy} in the leaderboard's data folder.`,
      });
      setAsking(false);
    } catch (error) {
      setCleared({
        error: true,
        text:
          error instanceof Error
            ? error.message
            : "The leaderboard could not be cleared.",
      });
    } finally {
      setBusy(false);
    }
  };

  const set =
    (key: "title" | "cost" | "places") => (e: { target: { value: string } }) =>
      setForm({ ...form, [key]: e.target.value });
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6 sm:p-10">
      <header>
        <h1 className="text-4xl font-bold">Settings</h1>
      </header>
      <Card className="max-w-xl p-6">
        <h2 className="mb-1 text-lg font-semibold">First? reward</h2>
        <p className="mb-3 text-sm text-muted">
          One reward the first viewers each stream can redeem. Viewers learn
          their place only after they redeem.
        </p>
        {saved && !saved.available && (
          <p className="mb-3 text-sm text-gold" role="status">
            Firebot is not offering channel point rewards to scripts, so the
            reward cannot be managed from here.
          </p>
        )}
        <form onSubmit={submit}>
          <fieldset disabled={busy || !saved} className="min-w-0 border-0 p-0">
            <Check
              label="Manage the reward (create it while live, hide it when offline)"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            <Label htmlFor="title">Reward title</Label>
            <Input
              id="title"
              value={form.title}
              onChange={set("title")}
              maxLength={45}
              required
            />
            <Label htmlFor="cost">Cost in channel points</Label>
            <Input
              id="cost"
              type="number"
              min={1}
              value={form.cost}
              onChange={set("cost")}
              required
            />
            <Label htmlFor="places">Places per stream</Label>
            <Input
              id="places"
              type="number"
              min={1}
              max={1000}
              value={form.places}
              onChange={set("places")}
              required
            />
          </fieldset>
          <div className="mt-4 flex items-center gap-3">
            <Button type="submit" disabled={busy || !saved}>
              Save
            </Button>
            {message && (
              <span
                className={cn(
                  "text-sm",
                  message.error ? "text-gold" : "text-muted",
                )}
                role="status"
              >
                {message.text}
              </span>
            )}
          </div>
        </form>
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">
            Look at the reward on Twitch
          </h3>
          <p className="mb-3 mt-1 text-sm text-muted">
            The reward is normally there only while you are live. Show it now to
            look at it on your channel, and hide it again afterwards. Save your
            settings first. While it is shown, any viewer may redeem it, and a
            redemption is real and earns real points.
          </p>
          <div className="flex gap-3">
            <Button
              type="button"
              variant="quiet"
              disabled={busy || !saved?.available || !saved?.enabled}
              onClick={() => void preview(true)}
            >
              Show on Twitch now
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={busy || !saved?.available}
              onClick={() => void preview(false)}
            >
              Hide
            </Button>
          </div>
        </div>
      </Card>
      <Card className="max-w-xl p-6">
        <h2 className="mb-1 text-lg font-semibold">Clear the leaderboard</h2>
        <p className="mb-3 text-sm text-muted">
          Start again from zero, for example after testing. Practice mode has
          its own wipe and is not touched.
        </p>
        {asking ? (
          <div
            role="alertdialog"
            aria-label="Confirm clearing the leaderboard"
            className="rounded-lg border border-gold p-4"
          >
            <p className="text-sm font-semibold text-gold">Are you sure?</p>
            <p className="mb-3 mt-1 text-sm text-muted">
              Every point and placement of every viewer, in every month, is
              deleted, and the First? places for the current stream start again.
              A copy of the whole history is saved first in the leaderboard's
              data folder, so it can be put back while Firebot is closed.
            </p>
            <div className="flex gap-3">
              <Button
                type="button"
                disabled={busy}
                onClick={() => void clear()}
              >
                Yes, clear everything
              </Button>
              <Button
                ref={cancelRef}
                type="button"
                variant="quiet"
                disabled={busy}
                onClick={() => setAsking(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            ref={openRef}
            type="button"
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setCleared(undefined);
              setAsking(true);
            }}
          >
            Clear the leaderboard…
          </Button>
        )}
        {cleared && (
          <p
            className={cn(
              "mt-3 text-sm",
              cleared.error ? "text-gold" : "text-muted",
            )}
            role="status"
          >
            {cleared.text}
          </p>
        )}
      </Card>
    </main>
  );
}

export function Standings({ active }: { active: boolean }) {
  const [data, setData] = useState<StandingsData | undefined>();
  const [stale, setStale] = useState(false);
  const [view, setView] = useState("top");
  const [span, setSpan] = useState("month");

  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const response = await fetch(`${LEADERBOARD}/data`, {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      const next = (await response.json()) as StandingsData;
      if (mine !== latest.current) {
        return;
      } // a newer request has started, so this answer is out of date
      setData(next);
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

  if (!data) {
    return (
      <main className="p-10 text-muted">
        {stale
          ? "The leaderboard could not be read. Trying again shortly."
          : "Loading…"}
      </main>
    );
  }
  const period = span === "month" ? data.month : data.allTime;
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6 sm:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-muted">
            Leaderboard · {span === "month" ? data.monthName : "All time"}
          </div>
          <h1 className="text-4xl font-bold">Standings</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "flex items-center gap-2 text-sm",
              stale ? "text-gold" : "text-muted",
            )}
            role="status"
          >
            <span
              className={cn(
                "size-2 rounded-full",
                stale ? "bg-gold" : "bg-live",
              )}
            />
            {stale ? "Out of date. Trying again…" : "Live"}
          </span>
          <Tabs value={span} onValueChange={setSpan}>
            <TabsList>
              <TabsTrigger value="month">{data.monthName}</TabsTrigger>
              <TabsTrigger value="all">All time</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={view} onValueChange={setView}>
            <TabsList>
              <TabsTrigger value="top">Top 5</TabsTrigger>
              <TabsTrigger value="all">Everyone</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </header>
      {period.rows.length === 0 ? (
        <Card className="p-8 text-muted">
          {span === "month"
            ? `No points yet in ${data.monthName}`
            : "No points yet"}
        </Card>
      ) : (
        <>
          <Podium rows={period.rows} />
          <Table period={period} limit={view === "top" ? 5 : undefined} />
        </>
      )}
    </main>
  );
}
