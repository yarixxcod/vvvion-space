import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("MEGA migration is repeatable and preserves old nodes and files", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table mega_nodes (id text primary key, used_bytes bigint not null);
      create table mega_entries (id text primary key, node_id text references mega_nodes, bytes bigint not null);
      insert into mega_nodes values ('legacy', 1024), ('other', 0);
      insert into mega_entries values ('file', 'legacy', 1024);
    `);
    const migration = await readFile(new URL("../migrations/0068_mega_direct.sql", import.meta.url), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const old = await db.query("select id, tls_mode, domain, agent_version from mega_nodes where id='legacy'");
    assert.deepEqual(old.rows, [{ id: "legacy", tls_mode: "none", domain: null, agent_version: 0 }]);
    const files = await db.query("select id, agent_reserved from mega_entries");
    assert.deepEqual(files.rows, [{ id: "file", agent_reserved: false }]);
    await db.exec("update mega_nodes set domain='disk.vvvion.space' where id='legacy'");
    await assert.rejects(db.exec("update mega_nodes set domain='disk.vvvion.space' where id='other'"), /duplicate key/);
    await assert.rejects(db.exec("update mega_nodes set domain='Disk.vvvion.space' where id='other'"), /check constraint/);
  } finally {
    await db.close();
  }
});
