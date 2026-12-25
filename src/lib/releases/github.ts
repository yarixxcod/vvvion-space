import { exeName, linuxName, semverOk, type LinuxPackage } from "../social/release-rules.ts";

export type ReleasePlatform = "android" | "windows" | "linux";
export const RELEASE_REPOS: Record<ReleasePlatform, string> = {
  android: "yarixxcod/vvvion-space-android",
  windows: "yarixxcod/vvvion-space-desktop",
  linux: "yarixxcod/vvvion-space-desktop",
};
export const ANDROID_PACKAGE = "space.vvvion.app";
/** The certificate every installed VVVion is signed with: a phone refuses an update signed by another one. */
export const ANDROID_SIGNER = "60fcb8c366daec4394478d441e3efec5b00a2df5942bf37194674d5ea781b950";

export type GhAsset = { id: number; name: string; size: number; digest?: string | null; state?: string };
export type GhRelease = { tag_name: string; name?: string | null; body?: string | null; draft: boolean; prerelease: boolean; published_at: string | null; html_url: string; assets: GhAsset[] };
/** A checked installer, ready to be handed out. */
export type SiteRelease = {
  tag: string; version: string; code: number; fileName: string; assetId: number; size: number; sha256: string;
  signature: string; notes: string; force: boolean; publishedAt: string; page: string;
  /** Linux only: the fields above describe the first of these files. */
  packages?: ReleasePackage[];
};
export type ReleasePackage = { kind: LinuxPackage; fileName: string; assetId: number; size: number; sha256: string; signature: string };

const ready = (asset: GhAsset) => asset.state === undefined || asset.state === "uploaded";
const find = (release: GhRelease, test: (name: string) => boolean) => release.assets.filter((asset) => ready(asset) && test(asset.name));

const INSTALLERS: Record<ReleasePlatform, RegExp> = { android: /\.apk$/i, windows: /setup\.exe$/i, linux: /_amd64\.deb$/i };

/** Android test builds are marked pre-release and stay out. Windows builds are always published as pre-release by their workflow. */
export function pickRelease(platform: ReleasePlatform, list: readonly GhRelease[]): GhRelease | null {
  const open = list.filter((item) => !item.draft && item.published_at && (platform === "android" ? !item.prerelease : semverOk(item.tag_name.replace(/^v/, ""))));
  open.sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!));
  return open.find((item) => find(item, (name) => INSTALLERS[platform].test(name)).length > 0) ?? null;
}

/** Text files of the release the check needs, besides the installer. */
export function neededFiles(platform: ReleasePlatform, release: GhRelease): { installer: GhAsset; rpm?: GhAsset; texts: Record<string, GhAsset> } {
  const one = (what: string, test: (name: string) => boolean) => {
    const found = find(release, test);
    if (found.length !== 1) throw new Error(found.length ? `В релизе несколько файлов: ${what}` : `В релизе нет файла: ${what}`);
    return found[0]!;
  };
  if (platform === "android") {
    const apks = find(release, (name) => /\.apk$/i.test(name));
    const installer = apks.length === 1 ? apks[0]! : one("APK для arm64-v8a", (name) => /arm64-v8a.*\.apk$/i.test(name));
    return { installer, texts: { package: one("APK-PACKAGE.txt", (name) => name === "APK-PACKAGE.txt"), signer: one("SIGNER-SHA256.txt", (name) => name === "SIGNER-SHA256.txt"), sums: one("SHA256SUMS", (name) => /^SHA256SUMS(\.txt)?$/.test(name)) } };
  }
  if (platform === "linux") {
    const [deb, rpm] = [one("пакет amd64.deb", (name) => /_amd64\.deb$/i.test(name)), one("пакет x86_64.rpm", (name) => /\.x86_64\.rpm$/i.test(name))];
    return { installer: deb, rpm, texts: { signature: one("подпись deb", (name) => name === `${deb.name}.sig`), rpmSignature: one("подпись rpm", (name) => name === `${rpm.name}.sig`), sums: one("SHA256SUMS", (name) => /^SHA256SUMS(\.txt)?$/.test(name)) } };
  }
  const installer = one("установщик x64-setup.exe", (name) => /x64-setup\.exe$/i.test(name));
  return { installer, texts: { signature: one("подпись установщика .sig", (name) => name === `${installer.name}.sig`), sums: one("SHA256SUMS", (name) => /^SHA256SUMS(\.txt)?$/.test(name)) } };
}

/** What people read in the update window: the author's words without build links. */
export function releaseNotes(body: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  return (body ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").split("\n").map((line) => line.replace(/^#{1,6}\s*/, "").replace(/\*\*/g, "").replace(/^[-*]\s+/, "• ").trimEnd())
    .filter((line) => !/^(Full Changelog|What's Changed|Verified upgrade|CI run)\b/i.test(line.trim()) && !/^\[force\]$/i.test(line.trim())).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000);
}

export function checkRelease(platform: ReleasePlatform, release: GhRelease, texts: Record<string, string>): SiteRelease {
  const { installer, rpm } = neededFiles(platform, release);
  const sums = new Map((texts.sums ?? "").split("\n").map((line) => /^([a-f0-9]{64})\s+\*?(?:.*\/)?(.+?)\s*$/i.exec(line)).filter((row) => row !== null).map((row) => [row[2]!, row[1]!.toLowerCase()]));
  // GitHub replaces spaces in file names, the checksum list keeps them.
  const sumOf = (asset: GhAsset) => {
    const sha256 = sums.get(asset.name) ?? [...sums].find(([name]) => name.replace(/\s/g, ".") === asset.name)?.[1];
    if (!sha256) throw new Error("В SHA256SUMS нет суммы установщика");
    if (asset.digest !== `sha256:${sha256}`) throw new Error("Контрольная сумма установщика не совпала");
    return sha256;
  };
  const sha256 = sumOf(installer);
  const common = { tag: release.tag_name, assetId: installer.id, size: installer.size, sha256, notes: releaseNotes(release.body), force: /^\s*\[force\]\s*$/im.test(release.body ?? ""), publishedAt: release.published_at!, page: release.html_url };
  if (platform === "android") {
    const info = /name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(texts.package ?? "");
    if (!info || info[1] !== ANDROID_PACKAGE) throw new Error("Это APK другого приложения");
    if ((texts.signer ?? "").trim().toLowerCase().replace(/:/g, "") !== ANDROID_SIGNER) throw new Error("APK подписан другим ключом, телефоны его не примут");
    if (!/^\d+(\.\d+){1,3}$/.test(info[3]!)) throw new Error("Версия APK записана неверно");
    return { ...common, version: info[3]!, code: Number(info[2]), fileName: `vvvion-space-${info[3]}.apk`, signature: "" };
  }
  const version = release.tag_name.replace(/^v/, "");
  if (platform === "linux") {
    const pack = (kind: LinuxPackage, asset: GhAsset, signature = ""): ReleasePackage => ({ kind, fileName: linuxName(version, kind), assetId: asset.id, size: asset.size, sha256: sumOf(asset), signature: signature.trim() });
    const packages = [pack("deb", installer, texts.signature), pack("rpm", rpm!, texts.rpmSignature)];
    return { ...common, version, code: 0, fileName: packages[0]!.fileName, signature: packages[0]!.signature, packages };
  }
  return { ...common, version, code: 0, fileName: exeName(version), signature: (texts.signature ?? "").trim() };
}
