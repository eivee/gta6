import { createEffect, untrack } from "solid-js";
import { useApp } from "../state";
import { Brand } from "./Brand";
import { Search } from "./Search";
import { MapOptions } from "./MapOptions";
import { CategoryList } from "./CategoryList";
import { InView } from "./InView";
import { PanelFooter } from "./PanelFooter";
import { t } from "../i18n";

/** The floating side panel. It slides away when closed; the map's Filters button brings it back. */
export function Panel() {
  const app = useApp();

  createEffect(
    () => app.state.panel.open,
    (open) => {
      document.body.classList.toggle("closed", !open);
      const t = setTimeout(() => untrack(app.map)?.invalidate(), 260); // after the slide
      return () => clearTimeout(t);
    },
  );

  return (
    <>
      <aside id="side" aria-label={t("mapOptions")}>
        <header>
          <Brand />
          <Search />
        </header>
        <MapOptions />
        <div id="scroll">
          <CategoryList />
          <InView />
        </div>
        <PanelFooter />
      </aside>
      <button
        type="button"
        class="side-toggle"
        aria-label={t(app.state.panel.open ? "hidePanel" : "filters")}
        onClick={() => app.setPanelOpen(!app.state.panel.open)}
      >
        <span aria-hidden="true">{app.state.panel.open ? "‹" : "›"}</span>
      </button>
    </>
  );
}
