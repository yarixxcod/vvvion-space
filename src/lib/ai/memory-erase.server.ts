import { DeleteObjectCommand, ListObjectVersionsCommand, type S3Client } from "@aws-sdk/client-s3";

/** Delete the exact key. A versioned S3 bucket reports the marker it just created. */
export async function eraseS3Memory(client: Pick<S3Client, "send">, bucket: string, key: string, signal: AbortSignal) {
  const options = { abortSignal: signal };
  const object = { Bucket: bucket, Key: key };
  const deleted = await client.send(new DeleteObjectCommand(object), options);
  if (!deleted.DeleteMarker && (!deleted.VersionId || deleted.VersionId === "null")) return;

  const versions: string[] = [];
  const markers: string[] = [];
  let cursor: { KeyMarker?: string; VersionIdMarker?: string } = {};
  for (;;) {
    signal.throwIfAborted();
    const page = await client.send(new ListObjectVersionsCommand({
      Bucket: bucket, Prefix: key, MaxKeys: 500, ...cursor,
    }), options);
    for (const [items, ids] of [[page.Versions, versions], [page.DeleteMarkers, markers]] as const) {
      for (const item of items ?? []) {
        if (item.Key !== key) continue;
        if (!item.VersionId) throw new Error("MEMORY_VERSION_ID_MISSING");
        ids.push(item.VersionId);
      }
    }
    if (!page.IsTruncated) break;
    if (!page.NextKeyMarker || (page.NextKeyMarker === cursor.KeyMarker &&
        page.NextVersionIdMarker === cursor.VersionIdMarker)) {
      throw new Error("MEMORY_VERSION_CURSOR_INVALID");
    }
    cursor = { KeyMarker: page.NextKeyMarker, VersionIdMarker: page.NextVersionIdMarker };
  }

  if (!versions.length && !markers.length) throw new Error("MEMORY_VERSION_LIST_EMPTY");

  // Keep deletion markers in place until the old payloads are gone.
  for (const version of [...versions, ...markers]) {
    signal.throwIfAborted();
    await client.send(new DeleteObjectCommand({ ...object, VersionId: version }), options);
  }
}
