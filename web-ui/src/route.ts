// Which section of the application an address names. Each section has an ordinary path below the application's address.
// @spec WUI-022
export const BASE = "/integrations/stream-scripts";

export type Section = "standings" | "quiz" | "practice" | "settings";

export const SECTIONS: { id: Section; title: string }[] = [
  { id: "standings", title: "Standings" },
  { id: "quiz", title: "Quiz" },
  { id: "practice", title: "Practice" },
  { id: "settings", title: "Settings" },
];

// The section a path opens; any path that names none opens Standings.
export function sectionOf(pathname: string): Section {
  if (!pathname.startsWith(`${BASE}/`)) {
    return "standings";
  }
  const rest = pathname.slice(BASE.length + 1).replace(/\/$/, "");
  return rest === "quiz" || rest === "practice" || rest === "settings"
    ? rest
    : "standings";
}

export function pathOf(section: Section): string {
  return section === "standings" ? `${BASE}/` : `${BASE}/${section}`;
}
