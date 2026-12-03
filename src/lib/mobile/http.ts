import { createHash } from "node:crypto";

export type Cursor = { at: string; id: string };
export type Page = { limit: number; cursor: Cursor | null };
type ErrorCode = keyof typeof errors;
const errors = {
  unauthorized: [401, "Войдите в аккаунт"],
  forbidden: [403, "Доступ запрещён"],
  bad_limit: [400, "Лимит должен быть от 1 до 50"],
  bad_cursor: [400, "Некорректный курсор"],
  bad_query: [400, "Слишком длинный запрос поиска"],
  rate_limited: [429, "Слишком много запросов"],
  unavailable: [503, "Раздел временно недоступен"],
} as const;

export class MobileError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(errors[code][1]);
    this.code = code;
  }
}

export function pageFrom(url: URL, scope: string, kind: "time" | "sku" = "time"): Page {
  const limit = url.searchParams.get("limit") ?? "30";
  if (!/^(?:[1-9]|[1-4]\d|50)$/.test(limit)) throw new MobileError("bad_limit");
  const raw = url.searchParams.get("cursor");
  if (raw === null) return { limit: Number(limit), cursor: null };
  if (!/^[\w-]{1,768}$/.test(raw)) throw new MobileError("bad_cursor");
  try {
    const [key, at, id] = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown[];
    if (key !== scope || typeof at !== "string" || typeof id !== "string" || !/^[\w:-]{1,160}$/.test(id)) {
      throw new Error();
    }
    const timestamp = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d(?::?\d\d)?)$/;
    if (kind === "time" ? !timestamp.test(at) || !Number.isFinite(Date.parse(at)) : at !== "") throw new Error();
    return { limit: Number(limit), cursor: { at, id } };
  } catch {
    throw new MobileError("bad_cursor");
  }
}

export function mobilePage<T>(rows: T[], limit: number, scope: string, key: (row: T) => Cursor, hasMore = rows.length > limit) {
  const items = rows.slice(0, limit);
  const last = hasMore ? items.at(-1) : undefined;
  const cursor = last === undefined ? null : key(last);
  return {
    items,
    nextCursor: cursor ? Buffer.from(JSON.stringify([scope, cursor.at, cursor.id])).toString("base64url") : null,
  };
}

export async function mobileGet<User extends { id: string }>(
  request: Request,
  authorize: (request: Request) => Promise<User>,
  read: (user: User, url: URL) => unknown,
  revalidate = false,
): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "private, no-store", Vary: "Cookie" });
  try {
    const user = await authorize(request);
    const data = await read(user, new URL(request.url));
    if (!revalidate) return Response.json(data, { headers });

    const body = JSON.stringify(data);
    const etag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
    headers.set("Cache-Control", "private, no-cache");
    headers.set("ETag", etag);
    const matches = request.headers.get("If-None-Match")?.split(",").some((tag) => {
      const clean = tag.trim();
      return clean === "*" || clean.replace(/^W\//, "") === etag;
    });
    if (matches) return new Response(null, { status: 304, headers });
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(body, { headers });
  } catch (error) {
    const code = error instanceof MobileError ? error.code : "unavailable";
    const [status, message] = errors[code];
    if (code === "rate_limited") headers.set("Retry-After", "600");
    return Response.json({ code, message }, { status, headers });
  }
}
