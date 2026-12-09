import { createHash } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { Sql } from "@/lib/db";
import { configuredVvvionS3 } from "@/lib/storage/vvvion-s3.server";

export type CircleStoryStore = {
  put(id: string, bytes: Buffer): Promise<void>;
  slice(
    id: string,
    start: number,
    length: number,
    total: number,
    signal: AbortSignal,
  ): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
};

import { STORY_STORE_TIMEOUT_MS } from "./circle-story-limits";

const keyOf = (id: string) => `vvvion-circle-stories/${id}`;
function isMissing(error: unknown): boolean {
  const value = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return (
    value?.$metadata?.httpStatusCode === 404 ||
    value?.name === "NoSuchKey" ||
    value?.name === "NotFound"
  );
}

/** Returns only authenticated S3 I/O, never an S3 or presigned URL. */
export function circleStoryStore(): CircleStoryStore | null {
  const configured = configuredVvvionS3();
  if (!configured) return null;
  const { bucket: Bucket, client } = configured;
  return {
    async put(id, bytes) {
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: keyOf(id),
          Body: bytes,
          ContentType: "application/octet-stream",
          ContentLength: bytes.length,
          CacheControl: "private, no-store",
          ContentMD5: createHash("md5").update(bytes).digest("base64"),
          // No public ACL. Bucket policy must keep this prefix private.
        }),
        { abortSignal: AbortSignal.timeout(STORY_STORE_TIMEOUT_MS) },
      );
    },
    async slice(id, start, length, total, signal) {
      const end = start + length - 1;
      const stop = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
      try {
        const object = await client.send(
          new GetObjectCommand({
            Bucket,
            Key: keyOf(id),
            Range: `bytes=${start}-${end}`,
          }),
          { abortSignal: stop },
        );
        if (!object.Body) throw new Error("S3 response body missing");
        const stream = object.Body.transformToWebStream();
        const reader = stream.getReader();
        const cancel = () => {
          void reader.cancel().catch(() => undefined);
        };
        stop.addEventListener("abort", cancel, { once: true });
        if (stop.aborted) cancel();
        try {
          if (
            object.ContentLength !== length ||
            object.ContentRange !== `bytes ${start}-${end}/${total}`
          )
            throw new Error("Unexpected S3 range");
          const result = new Uint8Array(length);
          let offset = 0;
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (offset + value.byteLength > length) throw new Error("Invalid S3 range length");
            result.set(value, offset);
            offset += value.byteLength;
          }
          if (offset !== length || stop.aborted) throw new Error("Incomplete S3 range");
          return result;
        } finally {
          stop.removeEventListener("abort", cancel);
          cancel();
          reader.releaseLock();
        }
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async remove(id) {
      const Key = keyOf(id);
      const abortSignal = AbortSignal.timeout(8_000);
      const options = { abortSignal };
      async function versions() {
        const payload: string[] = [];
        const markers: string[] = [];
        let cursor: { KeyMarker?: string; VersionIdMarker?: string } = {};
        for (let pages = 0; pages < 16; pages++) {
          const page = await client.send(
            new ListObjectVersionsCommand({ Bucket, Prefix: Key, MaxKeys: 500, ...cursor }),
            options,
          );
          for (const [entries, out] of [
            [page.Versions, payload],
            [page.DeleteMarkers, markers],
          ] as const) {
            for (const entry of entries ?? []) {
              if (entry.Key !== Key) continue;
              if (!entry.VersionId) throw new Error("Story object version ID missing");
              out.push(entry.VersionId);
            }
          }
          if (!page.IsTruncated) return { payload, markers };
          if (
            !page.NextKeyMarker ||
            (page.NextKeyMarker === cursor.KeyMarker &&
              page.NextVersionIdMarker === cursor.VersionIdMarker)
          ) {
            throw new Error("Story object version cursor invalid");
          }
          cursor = { KeyMarker: page.NextKeyMarker, VersionIdMarker: page.NextVersionIdMarker };
        }
        throw new Error("Story object version list limit exceeded");
      }

      // Plain DELETE removes unversioned objects and hides versioned ones.
      // Always inspect versions: a suspended bucket may still hold older
      // versions. A listing failure is not proof of deletion.
      await client.send(new DeleteObjectCommand({ Bucket, Key }), options);
      const found = await versions();
      for (const VersionId of [...found.payload, ...found.markers]) {
        await client.send(new DeleteObjectCommand({ Bucket, Key, VersionId }), options);
      }
      if (found.payload.length || found.markers.length) {
        const remaining = await versions();
        if (remaining.payload.length || remaining.markers.length) {
          throw new Error("Story object versions remain");
        }
      }
    },
  };
}

/**
 * Independent durable registry retains cleanup work after account/metadata
 * deletion or interrupted upload. A DB lease prevents replicas multiplying
 * network requests; the same delete is safe again after a crash.
 */
export async function drainCircleStoryObjects(sql: Sql, store: CircleStoryStore) {
  const rows = await sql<{ story_id: string; attempts: number }>`
    with due as (
      select o.story_id from circle_story_objects o
      where o.retry_at <= now() and not exists (select 1 from circle_stories s where s.id=o.story_id)
      order by o.retry_at, o.story_id
      limit 12 for update skip locked
    )
    update circle_story_objects o set retry_at=now()+interval '2 minutes', attempts=least(o.attempts+1,10)
    from due d where o.story_id=d.story_id returning o.story_id,o.attempts
  `;
  for (const row of rows) {
    try {
      await store.remove(row.story_id);
      await sql`delete from circle_story_objects where story_id=${row.story_id}`;
    } catch {
      const minutes = Math.min(1 << row.attempts, 120);
      await sql`update circle_story_objects set retry_at=now()+(${minutes}::int * interval '1 minute')
        where story_id=${row.story_id}`;
      console.warn("[circle stories] object cleanup postponed");
    }
  }
}
