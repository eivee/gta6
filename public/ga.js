// Google Tag Manager (container GTM-5V9DWPX5, which runs GA4) for the map and every static page. Only on
// the live site: never in PR previews, local builds or forks.
const ID = "GTM-5V9DWPX5";
if (location.hostname === "gta6.fbritoferreira.com") {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${ID}`;
  document.head.append(s);
}
