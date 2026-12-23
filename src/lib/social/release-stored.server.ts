import type { Sql } from "@/lib/db";
import { ReleaseStorageError, type BlobStore } from "@/lib/social/release-blob.server";

/** Installers uploaded by hand before GitHub: pieces in object storage, or in the database when it was down. */
export type StoredRelease = {
  slot: number;
  upload_id: string | null;
  chunk_bytes: number;
  size: number;
  next_idx: number;
  fallback_from: number | null;
};

export function releaseReader(sql: Sql, store: BlobStore | null, kind: "android" | "windows", row: StoredRelease): Pick<BlobStore, "get"> {
  return {
    async get(key) {
      const index = Number(key.slice(key.lastIndexOf("/") + 1));
      if (row.fallback_from == null || index < row.fallback_from) {
        if (!store) throw new ReleaseStorageError("get", new Error("MissingStore"));
        return store.get(key);
      }
      const parts = await sql<{ data: Uint8Array }>`
        select data from release_fallback_chunks where platform = ${kind} and slot = ${row.slot}
          and upload_id is not distinct from ${row.upload_id}::uuid and part_index = ${index}
      `;
      return parts[0]?.data ?? null;
    },
  };
}
