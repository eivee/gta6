// The site moved from fbritoferreira.github.io/gta6/ to its own domain in December 2026. A browser keeps
// what you marked found per site, and GitHub redirects the old address before any page loads there, so
// a browser's first visit here hops once to a page left on the old site (the fbritoferreira/gta6-move
// repository). That page reads the old progress and language and sends them back in #moved=.
// ponytail: remove after June 2027, together with the gta6-move repository.

const OLD = "https://fbritoferreira.github.io/gta6-move/";
const DONE = "moved";

type Moved = { found?: string | null; lang?: string | null };

/** What the old site's page sends: its localStorage "found" and "lang", as gzipped JSON in base64url. */
export async function unpack(s: string): Promise<Moved> {
  const bin = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const gunzip = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(gunzip).text()) as Moved;
}

export async function moveFromOldSite() {
  const sent = /^#moved=([\w-]*)$/.exec(location.hash);
  if (sent) {
    localStorage.setItem(DONE, "1");
    history.replaceState(history.state, "", location.pathname + location.search);
    const old = await unpack(sent[1]).catch((): Moved => ({}));
    if (old.found) {
      const mine = JSON.parse(localStorage.getItem("found") ?? "[]") as string[];
      localStorage.setItem("found", JSON.stringify([...new Set([...mine, ...(JSON.parse(old.found) as string[])])]));
    }
    if (old.lang && !localStorage.getItem("lang")) localStorage.setItem("lang", old.lang);
    return;
  }
  const firstVisit = !localStorage.getItem(DONE) && !localStorage.getItem("found");
  // Not in an embed (its storage is separate anyway) and not for crawlers, which keep no storage.
  if (
    location.hostname !== "gta6.fbritoferreira.com" ||
    !firstVisit ||
    window !== window.top ||
    /bot|crawl|spider|lighthouse|headless/i.test(navigator.userAgent)
  )
    return;
  localStorage.setItem(DONE, "1"); // before leaving, so a failed hop never loops
  location.replace(`${OLD}?to=${encodeURIComponent(location.href)}`);
  await new Promise(() => {}); // the page is leaving: start nothing else
}

try {
  await moveFromOldSite();
} catch {
  /* no storage (private mode): nothing to move */
}
