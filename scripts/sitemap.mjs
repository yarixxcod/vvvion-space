// The site map is written from the same lists the pages are made of, so a new section or topic cannot be forgotten.
//   node scripts/sitemap.mjs          writes public/sitemap.xml
//   node scripts/sitemap.mjs --check  fails when the file is out of date
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = "https://vvvion.space";
const LANGS = ["ru", "en", "kk"];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

export function sitemap() {
  // Read as text: the lists live in files with browser-only imports next to them.
  const places = read("src/lib/places.ts");
  const sections = [...places.slice(places.indexOf("PLACES")).matchAll(/^\s+slug: "([a-z-]+)"/gm)].map((match) => match[1]);
  const topics = [.../TOPICS = \[([^\]]+)\]/.exec(read("src/components/yaronetic/landing-topics.ts"))[1].matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
  if (sections.length < 5 || topics.length < 3) throw new Error("the lists of sections and topics were not found");
  const pages = ["/", "/about", ...topics.map((topic) => `/ai/${topic}`), ...sections.map((slug) => `/c/${slug}`), "/ai-bench"];
  const alternates = (path) => [
    ...LANGS.map((lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${SITE}${path}?lang=${lang}"/>`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${path}"/>`,
  ].join("\n");
  const rows = pages.flatMap((path) => LANGS.map((lang) => `  <url>\n    <loc>${SITE}${path}?lang=${lang}</loc>\n${alternates(path)}\n  </url>`));
  // The documents are written in Russian only.
  rows.push(`  <url>\n    <loc>${SITE}/legal</loc>\n  </url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join("\n")}\n</urlset>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = sitemap();
  if (process.argv.includes("--check")) {
    if (read("public/sitemap.xml") !== next) { console.error("public/sitemap.xml is out of date: run node scripts/sitemap.mjs"); process.exit(1); }
  } else writeFileSync(new URL("../public/sitemap.xml", import.meta.url), next);
}
