import { useApp } from "../state";
import { t } from "../i18n";

export function Brand() {
  const app = useApp();
  return (
    <div class="brand">
      {/* One heading, "Leonida: The open GTA 6 map", so search engines read what the page is. */}
      <h1 class="brand-title">
        <span class="wordmark">Leonida</span>
        <span class="vh">: </span>
        <span class="tagline">{t("tagline")}</span>
      </h1>
      <button class="icon-btn" type="button" aria-label={t("hidePanel")} onClick={() => app.setPanelOpen(false)}>
        ×
      </button>
    </div>
  );
}
