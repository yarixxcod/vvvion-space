import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { mobileError } from "./http.server";
import { readMobileFeedDelta, readMobileWidgets } from "./community.server";
import { loadMobileBank, loadMobileDisk, loadMobileServices } from "./sections.server";

const MAX_SYNC = 150_000;
const BASELINE_MS = 24 * 60 * 60_000;
let nextCleanup = 0;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("base64url");

export function readMobileSince(value: string | null, now = Date.now()) {
  if (value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) || !Number.isFinite(Date.parse(value)) || Date.parse(value) > now + 1_000)
    mobileError(400, "since должен быть UTC ISO 8601");
  return new Date(value).toISOString();
}

export async function loadMobileSync(userId: string, request: Request) {
  const since = readMobileSince(new URL(request.url).searchParams.get("since"));
  const sql = await getSql();
  if (Date.now() >= nextCleanup) {
    nextCleanup = Date.now() + 60_000;
    void sql`delete from mobile_sync_baselines where ctid in
      (select ctid from mobile_sync_baselines where watermark < now() - interval '24 hours' limit 1000)`.catch(() => undefined);
  }
  const last = since && Date.now() - Date.parse(since) <= BASELINE_MS
    ? await sql<{ hashes: Record<string, string> }>`select hashes from mobile_sync_baselines where actor_id = ${userId} and watermark = ${since}::timestamptz`
    : [];
  const baseline = last[0]?.hashes;
  const [feed, services, bank, disk, widgetState] = await Promise.all([
    readMobileFeedDelta(userId, since && baseline ? since : null, 20),
    loadMobileServices(userId, request),
    loadMobileBank(userId),
    loadMobileDisk(userId),
    readMobileWidgets(userId),
  ]);
  const now = feed.until;
  const reset = !baseline || feed.reset;
  const state = { services, bank, disk, widgets: widgetState.widgets };
  const hashes = Object.fromEntries(Object.entries(state).map(([key, value]) => [key, hash(value)]));
  const changed: Record<string, unknown> = Object.fromEntries(Object.entries(state).filter(([key]) => reset || hashes[key] !== baseline?.[key]));
  const needsFetch: string[] = [];
  const makePayload = () => ({ since, now, reset, feed, ...changed, ...(needsFetch.length ? { needsFetch } : {}) });
  // Keep the journal cursor usable: put large sections behind their own
  // endpoints with an explicit fetch hint, never a silently clipped snapshot.
  for (const [key] of Object.entries(changed).sort(([,a],[,b]) =>
      Buffer.byteLength(JSON.stringify(b)) - Buffer.byteLength(JSON.stringify(a)))) {
    if (Buffer.byteLength(JSON.stringify(makePayload())) <= MAX_SYNC) break;
    delete changed[key];
    delete hashes[key];
    needsFetch.push(key);
  }
  const payload = makePayload();
  if (Buffer.byteLength(JSON.stringify(payload)) > MAX_SYNC) mobileError(413, "Снимок ленты больше 150 КБ. Загрузите ленту отдельным запросом.");
  if (request.method !== "HEAD") await sql`insert into mobile_sync_baselines (actor_id, watermark, hashes) values
    (${userId}, ${now}::timestamptz, ${JSON.stringify(hashes)}::jsonb)
    on conflict (actor_id, watermark) do update set hashes = excluded.hashes`;
  return payload;
}
