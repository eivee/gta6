import { createEffect, Show } from "solid-js";
import { useApp } from "../state";
import { t } from "../i18n";

/** Shown when the map is opened from a progress link: replace this device's progress, add to it, or cancel. */
export function ProgressDialog() {
  const app = useApp();
  let dialog!: HTMLDialogElement;

  createEffect(
    () => !!app.state.progressOffer,
    (open) => {
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    },
  );

  const outdated = () => {
    const o = app.state.progressOffer;
    return o?.ok === false && o.reason === "outdated";
  };
  const offered = () => {
    const o = app.state.progressOffer;
    return o?.ok ? o.found.size : 0;
  };

  return (
    <dialog ref={dialog} aria-labelledby="progress-title" onClose={() => app.dismissProgress()}>
      <Show
        when={app.state.progressOffer?.ok}
        fallback={
          <>
            <h3 id="progress-title">{t("progressUnreadable")}</h3>
            <p>{outdated() ? t("progressOutdated") : t("progressIncomplete")}</p>
            <div class="row">
              <button class="btn primary" type="button" onClick={() => app.dismissProgress()}>
                {t("close")}
              </button>
            </div>
          </>
        }
      >
        <h3 id="progress-title">{t("progressLoad")}</h3>
        <p>{t("progressCounts", { offered: offered(), mine: app.state.found.size })}</p>
        <div class="row">
          <button class="btn primary" type="button" onClick={() => app.takeProgress("replace")}>
            {t("replaceMine")}
          </button>
          <button class="btn" type="button" onClick={() => app.takeProgress("add")}>
            {t("addToMine")}
          </button>
          <button class="btn" type="button" onClick={() => app.dismissProgress()}>
            {t("cancel")}
          </button>
        </div>
      </Show>
    </dialog>
  );
}
