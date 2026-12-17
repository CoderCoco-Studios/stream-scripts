// The standings page: the top of the board as podium cards, and a table of everyone.
// @spec WUI-012, WUI-013, WUI-014, WUI-015, WUI-016
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Period, Row, StandingsData } from "./api";
import { Card } from "./components/card";
import { Tabs, TabsList, TabsTrigger } from "./components/tabs";
import { cn } from "./lib";

const REFRESH_MS = 10_000;
const MEDALS = ["text-gold border-gold", "text-silver border-line", "text-bronze border-line"];
const fmt = (n: number) => n.toLocaleString("en-US");

function Podium({ rows }: { rows: Row[] }) {
  const best = Math.max(1, rows[0]?.score ?? 1);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {rows.slice(0, 3).map((row, i) => (
        <Card key={`${i}-${row.name}`} className={cn("flex flex-col gap-3 p-5", i === 0 && "border-gold")}>
          <span className={cn("flex size-8 items-center justify-center rounded-full border-2 text-sm font-bold", MEDALS[i])}>{i + 1}</span>
          <div className="truncate text-2xl font-bold">{row.name}</div>
          <div className={cn("text-4xl font-semibold tabular-nums", MEDALS[i].split(" ")[0])}>{fmt(row.score)}</div>
          <div className="h-1.5 rounded bg-line">
            <div className={cn("h-full rounded bg-current", MEDALS[i].split(" ")[0])} style={{ width: `${Math.round((row.score / best) * 100)}%` }} />
          </div>
        </Card>
      ))}
    </div>
  );
}

function Table({ period, limit }: { period: Period; limit?: number }) {
  const rows = limit ? period.rows.slice(0, limit) : period.rows;
  const showPlaces = !limit;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-xl border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="px-5 py-4 font-medium">Rank</th>
            <th className="px-2 py-4 font-medium">Viewer</th>
            <th className="px-2 py-4 text-right font-medium">Points</th>
            {!limit && period.titles.map((t) => <th key={t} className="px-2 py-4 text-right font-medium">{t}</th>)}
            {showPlaces && ["1st", "2nd", "3rd"].map((t) => <th key={t} className="px-2 py-4 text-right font-medium">{t}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${i}-${row.name}`} className="border-t border-line">
              <td className="px-5 py-3 tabular-nums text-muted">{i + 1}</td>
              <td className="px-2 py-3 font-medium">{row.name}</td>
              <td className="px-2 py-3 text-right font-semibold tabular-nums">{fmt(row.score)}</td>
              {!limit && row.columns.map((n, c) => <td key={c} className="px-2 py-3 text-right tabular-nums text-muted">{fmt(n)}</td>)}
              {showPlaces && row.places.map((n, c) => <td key={c} className="px-2 py-3 text-right tabular-nums text-muted">{n}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function App() {
  const [data, setData] = useState<StandingsData | undefined>();
  const [stale, setStale] = useState(false);
  const [view, setView] = useState("top");
  const [span, setSpan] = useState("month");

  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const response = await fetch("data", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as StandingsData;
      if (mine !== latest.current) return; // a newer request has started, so this answer is out of date
      setData(next);
      setStale(false);
    } catch {
      if (mine === latest.current) setStale(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return <main className="p-10 text-muted">{stale ? "The leaderboard could not be read. Trying again shortly." : "Loading…"}</main>;
  const period = span === "month" ? data.month : data.allTime;
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6 sm:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-muted">Leaderboard · {span === "month" ? data.monthName : "All time"}</div>
          <h1 className="text-4xl font-bold">Standings</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className={cn("flex items-center gap-2 text-sm", stale ? "text-gold" : "text-muted")} role="status">
            <span className={cn("size-2 rounded-full", stale ? "bg-gold" : "bg-live")} />
            {stale ? "Out of date. Trying again…" : "Live"}
          </span>
          <Tabs value={span} onValueChange={setSpan}>
            <TabsList><TabsTrigger value="month">{data.monthName}</TabsTrigger><TabsTrigger value="all">All time</TabsTrigger></TabsList>
          </Tabs>
          <Tabs value={view} onValueChange={setView}>
            <TabsList><TabsTrigger value="top">Top 5</TabsTrigger><TabsTrigger value="all">Everyone</TabsTrigger></TabsList>
          </Tabs>
        </div>
      </header>
      {period.rows.length === 0 ? (
        <Card className="p-8 text-muted">{span === "month" ? `No points yet in ${data.monthName}` : "No points yet"}</Card>
      ) : (
        <>
          <Podium rows={period.rows} />
          <Table period={period} limit={view === "top" ? 5 : undefined} />
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
