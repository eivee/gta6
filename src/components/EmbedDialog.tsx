import { createEffect, createMemo, createSignal } from "solid-js";
import { copy } from "../copy";
import { BASE, useApp } from "../state";
import { t } from "../i18n";

/** Builds the <iframe> code for the current view. */
export function EmbedDialog() {
  const app = useApp();
  const [height, setHeight] = createSignal(600);
  const [withView, setWithView] = createSignal(true);
  let dialog!: HTMLDialogElement;
  const close = () =>
    app.setState((s) => {
      s.embedOpen = false;
    });

  const code = createMemo(() => {
    app.moves(); // follow the view while the dialog is open
    const p = app.link(withView());
    p.set("embed", "1");
    const h = Math.max(200, height() || 600);
    return `<iframe src="${BASE}?${p}" width="100%" height="${h}" style="border:0" loading="lazy" title="${t("iframeTitle")}" allowfullscreen></iframe>`;
  });

  createEffect(
    () => app.state.embedOpen,
    (open) => {
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    },
  );

  return (
    <dialog ref={dialog} onClose={close}>
      <h3>{t("embedTitle")}</h3>
      <p>{t("embedText")}</p>
      <div class="row">
        <label>
          {t("height")}{" "}
          <input
            type="number"
            name="height"
            min="200"
            step="50"
            value={height()}
            onInput={(e) => setHeight(+e.currentTarget.value)}
          />{" "}
          px
        </label>
        <label>
          <input
            type="checkbox"
            name="withview"
            checked={withView()}
            onChange={(e) => setWithView(e.currentTarget.checked)}
          />{" "}
          {t("startAtView")}
        </label>
      </div>
      <textarea readonly name="code" aria-label={t("embedCode")} value={code()} />
      <div class="row">
        <button class="btn primary" type="button" onClick={(e) => void copy(code(), e.currentTarget)}>
          {t("copyCode")}
        </button>
        <button class="btn" type="button" onClick={close}>
          {t("close")}
        </button>
      </div>
    </dialog>
  );
}
