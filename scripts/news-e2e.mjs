import { createServer } from "vite";

/** The reader of news against real papers: how many stories of today it opens. Run by hand: node scripts/news-e2e.mjs */
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_SECRET = "news-e2e-secret-news-e2e-secret-news";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { fetchNews } = await vite.ssrLoadModule("/src/lib/news/service.ts"), { openArticle } = await vite.ssrLoadModule("/src/lib/news/article.server.ts");
  const rows = [...(await fetchNews(["KZ", "RU", "UZ", "KG", "BY"])).slice(0, 26), ...(await fetchNews(["RU"], "tech")).slice(0, 8)];
  let read = 0;
  for (const row of rows) {
    const { article, url } = await openArticle("e2e", row.url);
    if (article) read += 1;
    console.log(`${article ? "+" : "-"} ${row.source} | ${url.slice(0, 90)} | ${article ? `${article.blocks.length} parts, ${article.blocks.reduce((sum, one) => sum + (one.kind === "img" ? 0 : one.text.length), 0)} signs | ${article.blocks[0].text.slice(0, 70)} … ${article.blocks.at(-1).text.slice(0, 60)}` : ""}`);
    if (!article) {
      const page = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" } }).then((res) => res.text()).catch(() => ""), word = row.title.split(" ").slice(0, 3).join(" ");
      console.log(`  ? ${page.length} signs, <p> ${page.match(/<p[ >]/g)?.length ?? 0}, ld ${page.includes("ld+json")}, next ${page.includes("__NEXT_DATA__")}, state ${/window\.__\w+/.exec(page)?.[0]} | ${page.slice(0, 160).replace(/\s+/g, " ")} | ${page.slice(Math.max(0, page.lastIndexOf(word) - 60), page.lastIndexOf(word) + 500).replace(/\s+/g, " ")}`);
    }
    if (!article) console.log(`::warning title=no text::${row.source} ${url.slice(0, 120)}`);
  }
  console.log(`::notice title=stories::${read} of ${rows.length}`);
} finally { await vite.close(); }
