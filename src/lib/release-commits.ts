export const RELEASE_REPO = "yarixxcod/vvvion-space";
export const RELEASE_BRANCH = "fix/vps-docker-runtime";
export const RELEASE_HISTORY_URL = "https://github.com/" + RELEASE_REPO + "/commits/" + RELEASE_BRANCH;
export const RELEASE_PAGE_SIZE = 20;

export type ReleaseCommit = { sha: string; date: string; subject: string };
export type ReleaseFeed = { commits: ReleaseCommit[]; status: "ok" | "stale" | "unavailable" };

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function releaseSubject(value: unknown) {
  if (typeof value !== "string") return "";
  const line = value.split(/\r?\n/, 1)[0].trim();
  // No multiline commit body, unusual controls (including bidirectional
  // overrides), PR merge boilerplate, or credentials in the public journal.
  const safe = line
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, "")
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/gu, " ");
  if (/^Merge\b/i.test(safe) || /(?:\b(?:api[_ -]?key|password|secret|token|credential)\s*[:=]|\b(?:gh[pousr]_|github_pat_|sk-)[a-z0-9_-]{12,}|:[^\s/@]+@)/i.test(safe)) return "";
  const chars = [...safe];
  return chars.length > 160 ? chars.slice(0, 159).join("") + "…" : safe;
}

export function parseReleaseCommits(raw: unknown): ReleaseCommit[] {
  if (!Array.isArray(raw)) throw new Error("Unexpected GitHub commit response");
  const seen = new Set<string>();
  return raw.slice(0, RELEASE_PAGE_SIZE).flatMap(item => {
    const row = record(item);
    const commit = record(row.commit);
    const date = record(commit.committer).date;
    const sha = row.sha;
    const subject = releaseSubject(commit.message);
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha) || seen.has(sha) || !subject ||
        typeof date !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(date) ||
        !Number.isFinite(Date.parse(date))) return [];
    seen.add(sha);
    return [{ sha, subject, date }];
  });
}

export function releaseCommitUrl(sha: string) {
  return "https://github.com/" + RELEASE_REPO + "/commit/" + sha;
}
