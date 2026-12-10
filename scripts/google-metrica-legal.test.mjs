import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const readMigration = (name) => readFile(new URL("../migrations/" + name, import.meta.url), "utf8");

test("Google and Metrica legal update preserves publication history and drafts", async () => {
  const db = new PGlite();
  try {
    // The initial schema also references the Better Auth user table.
    await db.exec('create table "user" (id text primary key)');
    const schema = await readMigration("0066_registration_and_agent.sql");
    await db.exec(schema.slice(0, schema.indexOf('alter table "user"')));
    const migration = await readMigration("0094_google_metrica_legal.sql");
    const apply = () => db.transaction((tx) => tx.exec(migration));
    await db.exec("insert into legal_versions (id, privacy_html, terms_html) values ('draft', '<p>Owner draft</p>', '<p>Draft terms</p>')");
    await apply();
    await apply();
    let { rows } = await db.query("select * from legal_versions order by published_at nulls last");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].published_at, null);
    assert.match(rows[0].privacy_html, /^<p>Owner draft<\/p>/);
    assert.equal(rows[0].privacy_html.match(/<h3>Яндекс Метрика/g).length, 1);
    await db.exec("insert into legal_versions (id, privacy_html, terms_html, published_at) values ('old', '<p>Archived policy</p>', '<p>Old terms</p>', '2026-01-01'), ('live', '<p>Published custom contact</p>', '<p>Published terms</p>', '2026-02-01')");
    await apply();
    await apply();
    ({ rows } = await db.query("select * from legal_versions order by published_at nulls last"));
    assert.deepEqual(rows.slice(0, 2).map(({ id, privacy_html }) => [id, privacy_html]), [["old", "<p>Archived policy</p>"], ["live", "<p>Published custom contact</p>"]]);
    assert.equal(rows.length, 4);
    assert.match(rows[2].privacy_html, /^<p>Published custom contact<\/p>/);
    assert.match(rows[2].privacy_html, /href="\/legal#analytics"/);
    assert.match(rows[2].terms_html, /^<p>Published terms<\/p>/);
    assert.equal(rows[2].privacy_html.match(/<h3>Вход через Google/g).length, 1);
  } finally {
    await db.close();
  }
});
