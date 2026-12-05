import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("Circle migration restores legacy ownerless groups without changing active owners or DMs", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(readFileSync("migrations/0006_circle.sql", "utf8"));
  await pg.exec(`
    insert into rooms(id, kind, title, created_by) values
      ('orphan','group','Orphan','gone'), ('managed','group','Managed','newer'),
      ('empty','group','Empty','gone'), ('dm','dm',null,'gone');
    insert into room_members(room_id,user_id,joined_at) values
      ('orphan','newer','2024-01-02'), ('orphan','earlier','2024-01-01'),
      ('managed','newer','2024-01-02'), ('managed','earlier','2024-01-01'),
      ('dm','earlier','2024-01-01');
  `);
  const migration = readFileSync("migrations/0073_circle_recover_group_owner.sql", "utf8");
  await pg.exec(migration);
  await pg.exec(migration);
  const {rows} = await pg.query("select id, created_by from rooms order by id");
  assert.deepEqual(rows, [
    {id:"dm",created_by:"gone"}, {id:"empty",created_by:"gone"},
    {id:"managed",created_by:"newer"}, {id:"orphan",created_by:"earlier"},
  ]);
});
