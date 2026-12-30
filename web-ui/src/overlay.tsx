// The OBS overlay: this month's top 5 on a transparent background, sized for a browser source.
// @spec WUI-012, WUI-014, WUI-018
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { StandingsData } from "./api";
import { cn } from "./lib";

const REFRESH_MS = 10_000;
const COLORS = [
  "border-amber-400 text-amber-300",
  "border-slate-300 text-slate-200",
  "border-orange-400 text-orange-300",
  "border-slate-500 text-slate-400",
  "border-slate-500 text-slate-400",
];

function App() {
  const [data, setData] = useState<StandingsData | undefined>();

  const latest = useRef(0);
  useEffect(() => {
    document.body.classList.add("overlay");
    const load = async () => {
      const mine = ++latest.current;
      try {
        const response = await fetch("data", { cache: "no-store" });
        if (!response.ok) {
          return;
        }
        const next = (await response.json()) as StandingsData;
        if (mine === latest.current) {
          setData(next);
        }
      } catch {
        // The overlay keeps the last good view.
      }
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const rows = data?.month.rows.slice(0, 5) ?? [];
  if (!data || rows.length === 0) {
    return null;
  }
  return (
    <main className="flex w-96 flex-col gap-2 p-4 text-white">
      <h1 className="text-xl font-bold [text-shadow:0_2px_8px_rgba(0,0,0,.7)]">
        Top 5 in {data.monthName}
      </h1>
      {rows.map((row, i) => (
        <div
          key={`${i}-${row.name}`}
          className={cn(
            "flex items-center gap-3 rounded-xl border-l-4 bg-black/75 px-4 py-3",
            COLORS[i].split(" ")[0],
          )}
        >
          <span className={cn("w-6 font-bold", COLORS[i].split(" ")[1])}>
            {i + 1}
          </span>
          <span className="flex-1 truncate font-semibold">{row.name}</span>
          <span className="font-semibold tabular-nums">
            {row.score.toLocaleString("en-US")}
          </span>
        </div>
      ))}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
