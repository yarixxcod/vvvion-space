import { date, publicBenchKeys, variantEquivalent } from "./bench-data.ts";
import type { AiBenchModel, EpochModelFacts } from "./bench-types.ts";

export const EPOCH_MODELS = "https://epoch.ai/data/pcd/documentation";
export const EPOCH_BENCHMARKS = "https://epoch.ai/data/benchmarking";
export const EPOCH_ECI = "https://epoch.ai/eci";
const MODEL_CSV = "https://epoch.ai/data/all_ai_models.csv";
const ECI_CSV = "https://epoch.ai/data/eci_scores.csv";
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_ROWS = 20_000;
const FRESH = 12 * 60 * 60_000;
const STALE = 7 * 24 * 60 * 60_000;

type EpochFacts = Omit<EpochModelFacts, "eci" | "eciLow" | "eciHigh">;
type EpochScore = Pick<EpochModelFacts, "eci" | "eciLow" | "eciHigh">;
type KeyMap<T> = Map<string, T | null>;
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
function key(value: string) {
  // Punctuation and case are formatting only; never equate different model versions.
  return value.trim().normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function remember<T>(map: KeyMap<T>, name: string, data: T) {
  const k = variantEquivalent(key(name));
  if (!k) return;
  if (!map.has(k)) map.set(k, data);
  else if (map.get(k) !== data) map.set(k, null);
}

/** RFC 4180-style CSV, including quoted newlines and doubled quotes. Retain only the selected columns. */
function readCsv(csv: string, columns: string[], row: (data: string[]) => void) {
  const text = csv.replace(/^\ufeff/, "");
  let header: string[] | undefined;
  let positions: number[] = [];
  let record: string[] = [];
  let start = 0, rows = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length && i === start && !record.length) break;
    const quoted = text[start] === '"';
    if (i === start && quoted) {
      i++;
      for (;;) {
        const end = text.indexOf('"', i);
        if (end < 0) throw Error("Incomplete Epoch CSV quote");
        i = end + 1;
        if (text[i] !== '"') break;
        i++;
      }
    }
    const terminal = i === text.length;
    if (!terminal && text[i] !== "," && text[i] !== "\r" && text[i] !== "\n") {
      if (quoted) throw Error("Invalid Epoch CSV delimiter");
      continue;
    }
    const cell = text.slice(start, i);
    record.push(quoted ? cell.slice(1, -1).replace(/""/g, '"') : cell);
    if (text[i] === ",") { start = i + 1; continue; }
    if (!header) {
      header = record;
      positions = columns.map(value => record.indexOf(value));
      if (positions.some(index => index < 0)) throw Error("Unexpected Epoch CSV columns");
    } else if (record.length > 1 || record[0] !== "") {
      if (record.length !== header.length || ++rows > MAX_ROWS) throw Error("Unexpected Epoch CSV row");
      row(positions.map(index => record[index] ?? ""));
    }
    record = [];
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    start = i + 1;
  }
  if (!rows) throw Error("Empty Epoch CSV");
}

function nameField(raw: string) {
  const value = raw.trim();
  return value && value.length <= 200 && !/[\x00-\x1f\x7f]/u.test(value) ? value : undefined; // eslint-disable-line no-control-regex
}

function numeric(raw: string, min: number, max: number) {
  const clean = raw.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(clean)) return undefined;
  const number = Number(clean);
  return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
}

export function parseEpochModels(csv: string) {
  const models: KeyMap<EpochFacts> = new Map();
  readCsv(csv, ["Model", "Organization", "Publication date", "Parameters"], ([model, provider, published, parameters]) => {
    if (!nameField(model)) return;
    const data = { organization: nameField(provider), publicationDate: date(published), parameters: numeric(parameters, 1, 1e16) };
    if (data.organization || data.publicationDate || data.parameters) remember(models, model, data);
  });
  return models;
}

export function parseEpochEci(csv: string) {
  const models: KeyMap<EpochScore> = new Map();
  readCsv(csv, ["Model", "Display name", "model_versions", "eci", "eci_ci_low", "eci_ci_high"], ([model, label, modelVersions, point, lower, upper]) => {
    // If different versions were aggregated, don't label the result as one exact VVVion model.
    if (modelVersions.trim() || !nameField(model) || !nameField(label) || key(model) !== key(label)) return;
    const eci = numeric(point, -1_000, 1_000);
    if (eci == null) return;
    const eciLow = numeric(lower, -1_000, eci);
    const eciHigh = numeric(upper, eci, 1_000);
    remember(models, model, { eci, ...(eciLow != null && eciHigh != null ? { eciLow, eciHigh } : {}) });
  });
  return models;
}

function exact<T>(items: KeyMap<T> | undefined, model: AiBenchModel) {
  // Match the public model name, never an old internal runtime slot.
  const keys = new Set(publicBenchKeys(model.name).map(variantEquivalent));
  const found = new Set<T>();
  for (const k of keys) {
    const data = items?.get(k);
    if (data === null) return undefined;
    if (data !== undefined) found.add(data);
  }
  if (found.size !== 1) return undefined;
  const match = [...found][0];
  // Another source's slug may only veto a conflict; never supply a fallback match.
  const corroboration = model.benchSlug ? items?.get(variantEquivalent(key(model.benchSlug))) : undefined;
  return corroboration === null || (corroboration !== undefined && corroboration !== match) ? undefined : match;
}

export function joinEpoch(model: AiBenchModel, meta?: KeyMap<EpochFacts>, scores?: KeyMap<EpochScore>): AiBenchModel {
  const facts = exact(meta, model);
  const score = model.kind === "chat" ? exact(scores, model) : undefined;
  return facts || score ? { ...model, epoch: { ...facts, ...score } } : model;
}

async function readCsvFeed(url: string, etag: string | null, fetcher: Fetcher) {
  const response = await fetcher(url, {
    headers: { Accept: "text/csv", ...(etag ? { "If-None-Match": etag } : {}) },
    signal: AbortSignal.timeout(6_000), credentials: "omit", redirect: "error",
  });
  if (response.status === 304 && etag) return { etag, csv: undefined };
  const limit = url === ECI_CSV ? 256 * 1024 : MAX_BYTES;
  if (!response.ok || !response.body || !/^text\/csv(?:;|$)/i.test(response.headers.get("content-type") ?? "") ||
      Number(response.headers.get("content-length") ?? "0") > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw Error("Epoch feed unavailable");
  }
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  const chunks: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw Error("Epoch feed exceeds byte budget");
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return { csv: chunks.join(""), etag: response.headers.get("etag") };
  } finally { void reader.cancel().catch(() => undefined); }
}

function source<T>(url: string, parse: (csv: string) => T, fetcher: Fetcher, now: () => number) {
  let result: { data: T; fetchedAt: number; etag: string | null } | undefined;
  let retry = 0, pending: Promise<void> | undefined;
  function refresh() {
    if (pending || retry > now()) return pending;
    pending = readCsvFeed(url, result?.etag ?? null, fetcher).then(({ csv, etag }) => {
      if (csv !== undefined) result = { data: parse(csv), etag, fetchedAt: now() };
      else if (result) result.fetchedAt = now();
      retry = now() + FRESH;
    }).catch(() => { retry = now() + 10 * 60_000; }).finally(() => { pending = undefined; });
    return pending;
  }
  return async () => {
    const age = result ? now() - result.fetchedAt : Infinity;
    if (age >= STALE) await refresh();
    else if (age >= FRESH) void refresh();
    return result && now() - result.fetchedAt < STALE ? result : undefined;
  };
}

export function createEpochCache(fetcher: Fetcher = fetch, now = Date.now) {
  const models = source(MODEL_CSV, parseEpochModels, fetcher, now);
  const eci = source(ECI_CSV, parseEpochEci, fetcher, now);
  return async () => {
    const [facts, scores] = await Promise.all([models(), eci()]);
    return { facts: facts?.data, scores: scores?.data };
  };
}
