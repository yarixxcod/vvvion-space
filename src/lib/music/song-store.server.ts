import { createHash } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { byteRange } from "@/lib/http/byte-range";
import { serveFile } from "@/lib/social/file-accept";
import { configuredVvvionS3 } from "@/lib/storage/vvvion-s3.server";
import { partSize, SONG_PART, songParts } from "./song-parts";
import { playbackType } from "./tags";

const keyOf = (id: string, index: number) => `vvvion-music/${id}/${index}`;
function store() {
  const config = configuredVvvionS3();
  if (!config) throw new Error("Хранилище музыки не настроено");
  return config;
}

export async function putPart(id: string, index: number, bytes: Uint8Array) {
  const { bucket, client } = store();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: keyOf(id, index), Body: bytes, ContentLength: bytes.byteLength, ContentType: "application/octet-stream", CacheControl: "private, no-store", ContentMD5: createHash("md5").update(bytes).digest("base64") }), { abortSignal: AbortSignal.timeout(40_000) });
}
async function getPart(id: string, index: number, signal?: AbortSignal): Promise<Uint8Array> {
  const { bucket, client } = store();
  const stop = AbortSignal.timeout(30_000);
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: keyOf(id, index) }), { abortSignal: signal ? AbortSignal.any([signal, stop]) : stop });
  return object.Body ? object.Body.transformToByteArray() : new Uint8Array();
}
/** Fails when a part has stayed: the caller tries again later. Removing what is not there is no failure. */
export async function dropSong(id: string, size: number) {
  const { bucket, client } = store();
  for (let index = 0; index < songParts(size); index += 1) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: keyOf(id, index) }), { abortSignal: AbortSignal.timeout(10_000) });
}

/** Bytes [from, to) of an uploaded song. */
export async function songBytes(id: string, size: number, from: number, to: number): Promise<Uint8Array> {
  const out: Uint8Array[] = [];
  for (let index = Math.floor(from / SONG_PART); index * SONG_PART < Math.min(to, size); index += 1) {
    const part = await getPart(id, index);
    if (part.byteLength !== partSize(size, index)) throw new Error("Песня загрузилась не целиком");
    out.push(part.subarray(Math.max(0, from - index * SONG_PART), Math.min(part.byteLength, to - index * SONG_PART)));
  }
  return new Uint8Array(Buffer.concat(out));
}

export function giveSong(request: Request, song: { id: string; name: string; mime: string; size: number }): Response {
  const served = serveFile(playbackType(song.name, song.mime));
  const inline = new URL(request.url).searchParams.get("dl") !== "1" && served.inline;
  const headers = new Headers({
    "content-type": served.type, "cache-control": inline ? "private, max-age=86400" : "private, no-store", "x-content-type-options": "nosniff", "accept-ranges": "bytes",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(song.name)}`,
  });
  const asked = byteRange(request.headers.get("range"), song.size);
  if (asked === "bad") { headers.set("content-range", `bytes */${song.size}`); return new Response(null, { status: 416, headers }); }
  const start = asked ? asked.start : 0, end = asked ? asked.end : song.size - 1;
  headers.set("content-length", String(end - start + 1));
  if (asked) headers.set("content-range", `bytes ${start}-${end}/${song.size}`);
  const status = asked ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });
  let index = Math.floor(start / SONG_PART);
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      const first = index * SONG_PART;
      if (first > end) { controller.close(); return; }
      try {
        const part = await getPart(song.id, index, request.signal);
        if (part.byteLength !== partSize(song.size, index)) throw new Error("part");
        index += 1;
        controller.enqueue(part.subarray(Math.max(0, start - first), Math.min(part.byteLength, end - first + 1)));
        if (index * SONG_PART > end) controller.close();
      } catch (error) { controller.error(error); }
    },
  }, { highWaterMark: 1 }), { status, headers });
}
