import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { getSql, withTransaction, type Sql } from "@/lib/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function queueCircleAccountBlobs(sql: Sql, userId: string) {
  await sql`
    insert into circle_blob_gc (id)
    select u.id from file_uploads u
    where u.user_id = ${userId} and u.room_id <> 'shelf'
      and u.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    on conflict do nothing
  `;
}

/** Run only after the deleting transaction committed. Retry failures in later drains. */
export async function drainCircleBlobGc() {
  const sql = await getSql();
  const rows = await sql<{ id: string }>`select id from circle_blob_gc order by queued_at, id limit 64`;
  for (const { id } of rows) {
    if (!UUID.test(id)) continue;
    const remove = await withTransaction(async (tx) => {
      const [queued] = await tx`select id from circle_blob_gc where id = ${id} for update`;
      if (!queued) return false;
      await tx`select id from file_uploads where id = ${id} for update`;
      const refs = await tx`select 1 from room_files where blob_path = ${id} limit 1`;
      if (refs.length) {
        // Keep the queued work if older data has shared a blob. Rotating its
        // position lets later, unreferenced blobs get a cleanup opportunity.
        await tx`update circle_blob_gc set queued_at = now() where id = ${id}`;
        return false;
      }
      await tx`delete from file_uploads where id = ${id} and room_id <> 'shelf'`;
      const remaining = await tx`select 1 from file_uploads where id = ${id}`;
      if (remaining.length) {
        await tx`update circle_blob_gc set queued_at = now() where id = ${id}`;
        return false;
      }
      await tx`delete from file_chunks where id = ${id}`;
      return true;
    });
    if (!remove) continue;
    try {
      const root = join(process.cwd(), ".data", "circle-files");
      for (const name of [id, `${id}.json`]) {
        await unlink(join(root, name)).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
      await sql`delete from circle_blob_gc where id = ${id}`;
    } catch (error) {
      console.warn("[circle] could not reclaim a queued blob", error instanceof Error ? (error as NodeJS.ErrnoException).code : "unknown");
    }
  }
}

export function retryCircleBlobGc() {
  void drainCircleBlobGc().catch(() => console.warn("[circle] blob cleanup postponed"));
}
