// The application: a navigation and one section for each feature of the plugin. Sections are routes named by the
// path of the address, so switching does not reload the page, and every section stays mounted so that what a person
// has typed in one is still there when they come back.
// @spec WUI-021, WUI-022, WUI-023
import { useEffect, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { pathOf, SECTIONS, sectionOf, type Section } from "./route";
import { cn } from "./lib";
import { Practice } from "./practice";
import { Quiz } from "./quiz";
import { Settings, Standings } from "./standings";

const titleOf = (section: Section) =>
  SECTIONS.find(({ id }) => id === section)!.title;

function App() {
  const [section, setSection] = useState<Section>(() =>
    sectionOf(window.location.pathname),
  );

  // An address that names no section is shown as Standings at its own path, so Back and bookmarks agree with the page.
  useEffect(() => {
    if (window.location.pathname !== pathOf(section)) {
      window.history.replaceState(
        null,
        "",
        pathOf(section) + window.location.search,
      );
    }
    document.title = `${titleOf(section)} · Stream Scripts`;
  }, [section]);

  // Back and Forward move between sections.
  useEffect(() => {
    const onPop = () => setSection(sectionOf(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const open = (target: Section) => (event: MouseEvent) => {
    // Let the browser handle a new tab or window.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (target === section) {
      return;
    }
    window.history.pushState(null, "", pathOf(target));
    setSection(target);
  };

  return (
    <>
      <nav
        aria-label="Stream Scripts"
        className="border-b border-line bg-panel"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-3 sm:px-10">
          <span className="mr-2 font-bold tracking-wide">Stream Scripts</span>
          <ul className="inline-flex gap-1 rounded-full border border-line p-1">
            {SECTIONS.map(({ id, title }) => (
              <li key={id}>
                <a
                  href={pathOf(id)}
                  onClick={open(id)}
                  aria-current={id === section ? "page" : undefined}
                  className={cn(
                    "block rounded-full px-4 py-1.5 text-sm text-muted transition-colors focus-visible:outline-2 focus-visible:outline-gold",
                    id === section && "bg-gold font-semibold text-ground",
                  )}
                >
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div hidden={section !== "standings"}>
        <Standings active={section === "standings"} />
      </div>
      <div hidden={section !== "quiz"}>
        <Quiz active={section === "quiz"} />
      </div>
      <div hidden={section !== "practice"}>
        <Practice active={section === "practice"} />
      </div>
      <div hidden={section !== "settings"}>
        <Settings active={section === "settings"} />
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
