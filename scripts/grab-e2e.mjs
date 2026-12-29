import { spawnSync } from "node:child_process";

/** The downloader against the real networks: which of them open from here. Public posts only. Run by hand: node scripts/grab-e2e.mjs path/to/yt-dlp */
const LINKS = {
  youtube: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
  tiktok: "https://www.tiktok.com/@leenabhushan/video/6748451240264420610",
  instagram: "https://www.instagram.com/p/aye83DjauH/",
  x: "https://twitter.com/freethenipple/status/643211948184596480",
  vk: "https://vk.com/video-22822305_456242110",
  rutube: "https://rutube.ru/video/3eac3b4561676c17df9132a9a1e62e3e/",
  ok: "https://ok.ru/video/20079905452",
  vimeo: "https://vimeo.com/76979871",
  reddit: "https://www.reddit.com/r/videos/comments/6rrwyj/that_small_heart_attack/",
  soundcloud: "https://soundcloud.com/ethmusik/lostin-powers-she-so-heavy",
  dailymotion: "https://www.dailymotion.com/video/x5kesuj",
  facebook: "https://www.facebook.com/video.php?v=637842556329505",
  pinterest: "https://www.pinterest.com/pin/664281013778109217/",
  telegram: "https://t.me/telegram/195",
};
for (const [name, url] of Object.entries(LINKS)) {
  const ran = spawnSync("python3", ["-I", process.argv[2], "--ignore-config", "--no-warnings", "--color", "never", "--socket-timeout", "20", "--use-extractors", "all,-generic", "--js-runtimes", `node:${process.execPath}`, "-J", "--no-playlist", "--playlist-items", "1:10", "--", url], { encoding: "utf8", timeout: 90_000, maxBuffer: 64e6 });
  let info = null;
  try { info = JSON.parse(ran.stdout); } catch { /* nothing came */ }
  const formats = (info?.entries ?? [info]).flatMap((one) => one?.formats ?? []);
  console.log(`${formats.length ? "::notice" : "::warning"} title=${name}::${formats.length ? `${formats.length} formats, ${info.title?.slice(0, 60)}` : (ran.stderr || String(ran.error)).replace(/\s+/g, " ").slice(-300)}`);
}
