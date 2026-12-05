// Exercise the built Nitro entrypoint. An SSR-only ?url asset can appear in
// the document without being published in the public client asset directory.
const base = process.argv[2];
if (!base) throw new Error("Usage: node scripts/check-server-styles.mjs <origin>");
const home = await fetch(new URL("/", base), { signal: AbortSignal.timeout(5000) });
if (!home.ok) throw new Error("Homepage failed with HTTP " + home.status);
const html = await home.text();
const links = [...html.matchAll(/<link\b[^>]*\bhref="(\/assets\/[A-Za-z0-9._-]+\.css)"[^>]*>/gi)];
const paths = new Set(links.map((match) => match[1]));
if (!paths.size) throw new Error("Built homepage does not link to a local stylesheet");
for (const path of paths) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(5000) });
  if (!response.ok || !/^text\/css\b/i.test(response.headers.get("content-type") || "")) {
    await response.body?.cancel();
    throw new Error(`Broken homepage stylesheet: ${path} (HTTP ${response.status})`);
  }
  if (!(await response.text()).trim()) throw new Error("Empty stylesheet: " + path);
}
console.log(`Verified ${paths.size} homepage stylesheet(s) on built Nitro server`);
