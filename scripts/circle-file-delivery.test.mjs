import assert from "node:assert/strict";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.VITE_AUTH_ENABLED = "true";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
// Everything below goes through the seal: the bytes come out the same, the database holds none of them.
process.env.VVVION_CHAT_KEY = "5e".repeat(32);

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { handleCircleUpload, readCircleFile } = await vite.ssrLoadModule("/src/lib/social/circle-files.ts");
  const ctx = await auth.$context;
  const owner = await ctx.internalAdapter.createUser({ email: "circle-file-owner@example.test", emailVerified: true, name: "Upload Owner" });
  const other = await ctx.internalAdapter.createUser({ email: "circle-file-other@example.test", emailVerified: true, name: "Other" });
  const ownerSession = await ctx.internalAdapter.createSession(owner.id);
  const otherSession = await ctx.internalAdapter.createSession(other.id);
  const ownerHeaders = { authorization: "Bearer " + ownerSession.token };
  const otherHeaders = { authorization: "Bearer " + otherSession.token };
  const roomId = crypto.randomUUID();
  const sql = await getSql();
  await sql`insert into rooms (id, kind, title, created_by) values (${roomId}, 'group', 'Attachment smoke', ${owner.id})`;
  await sql`insert into room_members (room_id, user_id) values (${roomId}, ${owner.id})`;
  const base = "http://localhost:8080/api/circle-file";
  const upload = (body) => handleCircleUpload(new Request(base, {method: "POST", headers: {...ownerHeaders,"content-type":"application/json"}, body: JSON.stringify(body)}));
  const file = Buffer.from("VVVion attachment smoke\n");
  const start = await upload({op:"start",roomId,name:"note.txt",mime:"text/plain",size:file.length});
  assert.equal(start.status, 200);
  const {id} = await start.json();
  assert.equal((await upload({op:"chunk",id,index:0,data:file.toString("base64")})).status,200);
  const finishBody = {op:"finish",id,body:"File caption"};
  const results = await Promise.all([upload(finishBody), upload(finishBody)]);
  assert.deepEqual(results.map(r=>r.status), [200,200]);
  const [first, second] = await Promise.all(results.map(r=>r.json()));
  assert.equal(first.messageId,second.messageId);
  assert.equal((await sql`select id from room_messages where room_id = ${roomId}`).length,1);
  assert.equal((await sql`select id from room_files where room_id = ${roomId}`).length,1);

  assert.ok((await sql`select data from file_chunks where id = ${id}`).every((row) => row.data.startsWith("vvs1.")));
  assert.ok((await sql`select body from room_messages where room_id = ${roomId}`)[0].body.startsWith("vvs1."));
  const url = base + "/" + id;
  assert.equal((await readCircleFile(new Request(url),id)).status,401);
  assert.equal((await readCircleFile(new Request(url,{headers:otherHeaders}),id)).status,403);
  const response = await readCircleFile(new Request(url,{headers:{...ownerHeaders,range:"bytes=0-5"}}),id);
  assert.equal(response.status,206);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.equal(await response.text(),file.subarray(0,6).toString());
  const head = await readCircleFile(new Request(url,{method:"HEAD",headers:ownerHeaders}),id);
  assert.equal(head.status,200);
  assert.equal(head.headers.get("content-length"),String(file.length));
  console.log("Circle upload retry: one message and one file; authenticated Range and HEAD access.");
} finally {
  await vite.close();
}
