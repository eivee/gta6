import { For, Show } from "solid-js";
import type { Style } from "../url";
import { useApp } from "../state";
import { copy } from "../copy";

const STYLES: { value: Style; label: string }[] = [
  { value: "night", label: "Night" },
  { value: "day", label: "Day" },
];

/** Base map switch plus the district and found toggles. */
export function MapOptions() {
  const app = useApp();
  const progress = (name: string) => {
    const p = app.districtProgress(name);
    return `${p.got} of ${p.total} found`;
  };
  return (
    <div class="bar">
      <div class="seg" role="radiogroup" aria-label="Base map">
        <For each={STYLES}>
          {(s) => (
            <label>
              <input
                type="radio"
                name="style"
                value={s.value}
                checked={app.style() === s.value}
                onChange={() => app.setStyle(s.value)}
              />{" "}
              {s.label}
            </label>
          )}
        </For>
      </div>
      <Show when={app.district()}>
        {(name) => (
          <button
            class="chip chip-on"
            type="button"
            aria-label={`Showing only ${name()}, ${progress(name())}. Show all districts`}
            onClick={app.allDistricts}
          >
            Only {name()}, {progress(name())} <span aria-hidden="true">×</span>
          </button>
        )}
      </Show>
      <Chip label="Districts" name="labels" checked={app.labels()} onChange={app.setLabels} />
      <Chip label="Hide found" name="hidefound" checked={app.hideFound()} onChange={app.setHideFound} />
      <Chip label="Standard edition" name="edition" checked={app.hideUltimate()} onChange={app.setHideUltimate} />
      <button
        class="chip share-progress"
        type="button"
        title="Copy a link that carries your found list to another device"
        onClick={(e) => void copy(app.progressLink(), e.currentTarget)}
      >
        Share progress
      </button>
    </div>
  );
}

function Chip(props: { label: string; name: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="chip">
      <input
        type="checkbox"
        name={props.name}
        checked={props.checked}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
      />{" "}
      {props.label}
    </label>
  );
}
