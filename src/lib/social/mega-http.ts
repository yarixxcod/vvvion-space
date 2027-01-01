import { auth } from "@/lib/auth/server";
import { megaBrowserOrigin, megaPageOrigin } from "@/lib/social/mega-browser-origins";
import { playbackType } from "@/lib/music/tags";
import { byteRange } from "@/lib/http/byte-range";
import { serveFile } from "@/lib/social/file-accept";
import { assertActive } from "@/lib/social/access";
import { StreamBreak } from "@/lib/files/stream-in.server";
import { MEGA_CHUNK, MEGA_PIECE } from "@/lib/social/mega-plan";
import { beginMegaUpload, canUploadMegaDirect, cancelMegaUpload, finishMegaUpload, megaDownloadMeta, megaDownloadUrl, megaPartUrl, publicMegaFileBody, publicMegaFileMeta, readMegaDownload, readMegaShare, stampMegaHead, streamMega, uploadOffset, writeMegaChunk, writeMegaChunkStream } from "@/lib/social/mega";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function requireUser(request: Request): Promise<string | Response> {
  const headers = new Headers(request.headers);
  const token = new URL(request.url).searchParams.get("t");
  if (!headers.get("authorization") && token && token.length >= 16 && token.length <= 2000 && /^[\w.~+/-]+=*$/.test(token)) {
    headers.set("authorization", `Bearer ${token}`);
  }
  const session = await auth.api.getSession({ headers });
  const id = session?.user?.id;
  if (!id) return json(401, { message: "Нужен аккаунт" });
  try {
    await assertActive(id);
  } catch (error) {
    return json(403, { message: error instanceof Error ? error.message : "Аккаунт закрыт" });
  }
  return id;
}

function fail(error: unknown): Response {
  const message = error instanceof Error ? error.message : "Не получилось";
  if (error instanceof StreamBreak) return json(409, { message });
  const status = /нет места/.test(message) ? 507 : /не отвечает|не ответил/.test(message) ? 503 : /не действует|не хватает|Нужно|почту/i.test(message) ? 402 : /не найден|Не найдено|вышло/i.test(message) ? 404 : 400;
  return json(status, { message });
}

export async function handleMega(request: Request): Promise<Response> {
  const userId = await requireUser(request);
  if (userId instanceof Response) return userId;
  const type = request.headers.get("content-type") || "";
  try {
    if (type.includes("application/octet-stream")) {
      const id = request.headers.get("x-mega-id") || "";
      const offset = Number(request.headers.get("x-mega-offset") || "");
      if (!UUID.test(id) || !Number.isInteger(offset)) return json(400, { message: "Кусок файла не принят" });
      const declared = Number(request.headers.get("content-length") || "");
      const stream = request.body;
      if (request.headers.get("x-mega-flow") === "1") {
        if (!stream || !Number.isInteger(declared) || declared < 1 || declared > MEGA_PIECE) return json(413, { message: "Кусок файла не принят" });
        return json(200, { received: await streamMega(userId, id, offset, stream, declared) });
      }
      if (request.headers.get("x-mega-stamp") === "1" || !stream || !Number.isInteger(declared) || declared < 1 || declared > MEGA_CHUNK) {
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.length < 1 || bytes.length > MEGA_CHUNK) return json(413, { message: "Кусок файла не принят" });
        if (request.headers.get("x-mega-stamp") === "1") {
          await stampMegaHead(userId, id, bytes);
          return json(200, { ok: true });
        }
        await writeMegaChunk(userId, id, offset, bytes);
        return json(200, { ok: true });
      }
      await writeMegaChunkStream(userId, id, offset, stream, declared);
      return json(200, { ok: true });
    }
    const body = (await request.json().catch(() => null)) as { op?: string; id?: string; name?: string; parent?: string | null; mime?: string; size?: number; offset?: number; length?: number } | null;
    if (!body || (body.op !== "start" && body.op !== "finish" && body.op !== "cancel" && body.op !== "status" && body.op !== "part")) return json(400, { message: "Нечего отправить" });
    if (body.op === "start") {
      const id = await beginMegaUpload(userId, body.name || "файл", body.parent ?? null, body.mime || "", Number(body.size), body.id);
      const direct = megaBrowserOrigin(request.headers.get("origin")) && await canUploadMegaDirect(userId, id);
      return json(200, { id, direct });
    }
    if (!body.id || !UUID.test(body.id)) return json(400, { message: "Файл не найден" });
    if (body.op === "part") {
      const direct = megaBrowserOrigin(request.headers.get("origin"));
      const url = direct ? await megaPartUrl(userId, body.id, Number(body.offset), Number(body.length)) : null;
      return json(200, { url });
    }
    if (body.op === "status") {
      const received = await uploadOffset(userId, body.id);
      return json(200, { received });
    }
    if (body.op === "cancel") {
      await cancelMegaUpload(userId, body.id);
      return json(200, { ok: true });
    }
    await finishMegaUpload(userId, body.id);
    return json(200, { ok: true });
  } catch (error) {
    return fail(error);
  }
}

async function megaRedirect(
  request: Request,
  file: Parameters<typeof megaDownloadUrl>[0],
  id: string,
  mime: string,
  inline: boolean,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.searchParams.get("proxy") === "1" || !megaBrowserOrigin(megaPageOrigin(request))) return null;
  const location = await megaDownloadUrl(file, id, request.method === "HEAD" ? "HEAD" : "GET", mime, inline);
  return location ? new Response(null, {
    status: 302, headers: { location, "cache-control": "private, no-store", "referrer-policy": "no-referrer" },
  }) : null;
}

function unsat(headers: Headers, size: number): Response {
  headers.set("content-range", `bytes */${size}`);
  headers.delete("content-length");
  return new Response(null, { status: 416, headers });
}

export async function readMega(request: Request, id: string): Promise<Response> {
  const userId = await requireUser(request);
  if (userId instanceof Response) return userId;
  try {
    const query = new URL(request.url).searchParams;
    if (query.get("small") === "1") return await (await import("@/lib/social/file-small.server")).smallOf(request, id, (asked) => readMega(asked, id));
    const shared = query.get("room") === "1";
    return await giveMega(request, id, await megaDownloadMeta(userId, id, shared), (asked) => shared ? readMegaShare(userId, id, asked) : readMegaDownload(userId, id, asked));
  } catch (error) {
    return fail(error);
  }
}

type MegaMeta = Awaited<ReturnType<typeof megaDownloadMeta>>;
/** One file, whole or a part of it. Who may read it has been checked by the caller. */
export async function giveMega(request: Request, id: string, file: MegaMeta, read: (range: { start: number; end: number } | null) => Promise<{ response: Response }>): Promise<Response> {
  const url = new URL(request.url);
  const mime = playbackType(file.name, file.mime || "");
  const served = serveFile(mime);
  const inline = url.searchParams.get("dl") !== "1" && served.inline;
  const headers = new Headers({
    "content-type": served.type,
    "cache-control": inline ? "private, max-age=86400" : "private, no-store",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  });
  if (file.size > 0) headers.set("content-length", String(file.size));
  const asked = byteRange(request.headers.get("range"), file.size);
  if (asked === "bad") return unsat(headers, file.size);
  const direct = await megaRedirect(request, file, id, mime, inline);
  if (direct) return direct;
  if (request.method === "HEAD") {
    if (asked) {
      headers.set("content-range", `bytes ${asked.start}-${asked.end}/${file.size}`);
      headers.set("content-length", String(asked.end - asked.start + 1));
      return new Response(null, { status: 206, headers });
    }
    return new Response(null, { status: 200, headers });
  }
  const part = await read(asked);
  if (part.response.status === 416 || !part.response.body) return unsat(headers, file.size);
  if (asked) {
    headers.set("content-range", `bytes ${asked.start}-${asked.end}/${file.size}`);
    headers.set("content-length", String(asked.end - asked.start + 1));
    return new Response(part.response.body, { status: 206, headers });
  }
  return new Response(part.response.body, { status: 200, headers });
}

const PUBLIC_TOKEN = /^[A-Za-z0-9_-]{16,32}$/;

export async function readPublicMegaHttp(request: Request, token: string, id: string): Promise<Response> {
  if (!PUBLIC_TOKEN.test(token) || !UUID.test(id)) return json(404, { message: "Ссылка не действует" });
  try {
    const file = await publicMegaFileMeta(token, id);
    if (!file) return json(404, { message: "Ссылка не действует" });
    const mime = playbackType(file.name, file.mime || "");
    const served = serveFile(mime);
    const url = new URL(request.url);
    const inline = url.searchParams.get("dl") !== "1" && served.inline;
    const headers = new Headers({
      "content-type": served.type,
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      "accept-ranges": "bytes",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    });
    if (file.size > 0) headers.set("content-length", String(file.size));
    const asked = byteRange(request.headers.get("range"), file.size);
    if (asked === "bad") return unsat(headers, file.size);
    const direct = await megaRedirect(request, file, id, mime, inline);
    if (direct) return direct;
    if (request.method === "HEAD") {
      if (asked) {
        headers.set("content-range", `bytes ${asked.start}-${asked.end}/${file.size}`);
        headers.set("content-length", String(asked.end - asked.start + 1));
        return new Response(null, { status: 206, headers });
      }
      return new Response(null, { status: 200, headers });
    }
    const upstream = await publicMegaFileBody(token, id, asked);
    if (upstream.status === 416 || !upstream.body) return unsat(headers, file.size);
    if (asked) {
      headers.set("content-range", `bytes ${asked.start}-${asked.end}/${file.size}`);
      headers.set("content-length", String(asked.end - asked.start + 1));
      return new Response(upstream.body, { status: 206, headers });
    }
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return json(404, { message: "Ссылка не действует" });
  }
}
