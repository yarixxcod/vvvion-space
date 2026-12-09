import { readFileSync } from "node:fs";

const floors = { "@tanstack/react-start": [1, 168, 60], "@tanstack/start-server-core": [1, 169, 39] };
function fixed(version, minimum) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) return false;
  const parts = version.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (parts[i] !== minimum[i]) return parts[i] > minimum[i];
  return true;
}
const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));
for (const [pkg, floor] of Object.entries(floors)) {
  const paths = Object.entries(packages).filter(([path]) => path.endsWith("node_modules/" + pkg));
  if (!paths.length) throw new Error(`Missing ${pkg} in lockfile`);
  for (const [path, { version }] of paths) {
    const installed = JSON.parse(readFileSync(path + "/package.json", "utf8")).version;
    if (!fixed(version, floor) || version !== installed) throw new Error(`CVE-2026-102989: unexpected version at ${path} (locked ${version}, installed ${installed})`);
    console.log(`[TanStack security] ${pkg}@${version}`);
  }
}
