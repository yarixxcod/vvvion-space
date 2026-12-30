import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("the app keeps a calendar and gives out a chat, an answer and a page by a link", async () => {
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { PGLITE_DATA_DIR: "memory", VITE_AUTH_ENABLED: "true", BETTER_AUTH_URL: "http://localhost:8080" });
  const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
    const ctx = await auth.$context;
    const owner = (await ctx.internalAdapter.createUser({ name: "Test", email: "calendar-test@example.test" })).id;
    const other = (await ctx.internalAdapter.createUser({ name: "Other", email: "calendar-other@example.test" })).id;
    const { calendarAct, calendarFor } = await vite.ssrLoadModule("/src/lib/mobile/calendar.server.ts");
    const month = (from, to, user = owner) => calendarFor(user, new URLSearchParams({ from, to }));
    const said = (work, pattern) => assert.rejects(work, (error) => pattern.test(error.message));

    // A series on Sundays, its one day and the whole of it moved.
    const made = await calendarAct(owner, { action: "create", title: "Баня", starts_at: "2027-01-03T10:00:00.000Z", ends_at: "2027-01-03T12:00:00.000Z", tz: "Asia/Almaty", rrule: "FREQ=WEEKLY;BYDAY=SU", reminders: [{ minutes_before: 60 }] });
    const starts = async () => (await month("2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z")).events.map((item) => item.startsAt.slice(0, 16)).sort();
    assert.deepEqual(await starts(), ["2027-01-03T10:00", "2027-01-10T10:00", "2027-01-17T10:00", "2027-01-24T10:00", "2027-01-31T10:00"]);
    assert.equal((await calendarFor(owner, new URLSearchParams({ event: made.id }))).event.reminders[0].minutesBefore, 60);
    await said(calendarAct(owner, { action: "update", id: made.id, title: "x" }), /какие повторы/);
    await calendarAct(owner, { action: "update", id: made.id, scope: "all", occurrence_at: "2027-01-17T10:00:00.000Z", starts_at: "2027-01-17T11:00:00.000Z", ends_at: "2027-01-17T12:30:00.000Z" });
    assert.deepEqual(await starts(), ["2027-01-03T11:00", "2027-01-10T11:00", "2027-01-17T11:00", "2027-01-24T11:00", "2027-01-31T11:00"], "the days before the opened one stay");
    const alone = await calendarAct(owner, { action: "update", id: made.id, scope: "this", occurrence_at: "2027-01-10T11:00:00.000Z", starts_at: "2027-01-11T09:00:00.000Z", ends_at: "2027-01-11T10:00:00.000Z" });
    assert.notEqual(alone.id, made.id);
    assert.deepEqual(await starts(), ["2027-01-03T11:00", "2027-01-11T09:00", "2027-01-17T11:00", "2027-01-24T11:00", "2027-01-31T11:00"]);
    await calendarAct(owner, { action: "remove", id: made.id, scope: "this_and_future", occurrence_at: "2027-01-24T11:00:00.000Z" });
    assert.deepEqual(await starts(), ["2027-01-03T11:00", "2027-01-11T09:00", "2027-01-17T11:00"]);
    await calendarAct(owner, { action: "update", id: alone.id, rrule: "FREQ=DAILY;COUNT=2", all_day: true, color: "rose" });
    assert.equal((await calendarFor(owner, new URLSearchParams({ event: alone.id }))).event.color, "rose");
    assert.equal((await starts()).length, 4);
    await said(calendarAct(owner, { action: "update", id: alone.id, scope: "all", starts_at: "nonsense" }), /время/);
    await said(calendarAct(other, { action: "remove", id: made.id, scope: "all" }), /не найдено/);
    assert.deepEqual((await month("2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z", other)).events, []);
    assert.equal((await calendarAct(owner, { action: "parse", phrase: "завтра в 15:00 стоматолог", tz: "Asia/Almaty" })).draft.title.toLowerCase(), "стоматолог");

    // A chat with a job of the agent, a page and an attachment.
    const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
    const sql = await getSql();
    const { asCloudChat, persistCloudChat } = await vite.ssrLoadModule("/src/lib/ai/cloud.ts");
    const now = Date.now(), task = "11111111-2222-4333-8444-555555555555";
    const page = `<!doctype html><html><head><title>Презентация</title></head><body>${"<section>Слайд</section>\n".repeat(20)}</body></html>`;
    await sql`insert into agent_tasks (id, user_id, chat_id, message_id, model, title, goal, status, progress) values (${task}::uuid, ${owner}, 'share-test-chat', 'answer-1', 'm', 'Презентация', 'секретная цель', 'done', ${JSON.stringify({ plan: [{ title: "Собрать", status: "done" }], steps: [{ id: "s", tool: "web_search", detail: "факты", status: "done", at: 1 }], files: [], sources: [], next: [], tokens: 5 })}::jsonb)`;
    assert.deepEqual(await persistCloudChat(owner, asCloudChat({ id: "share-test-chat", title: "Разговор", createdAt: now, updatedAt: now, messages: [
      { id: "question-1", role: "user", content: "Первый вопрос", createdAt: now }, { id: "answer-0", role: "assistant", content: "Первый ответ", createdAt: now },
      { id: "question-2", role: "user", content: "Сделай презентацию", createdAt: now }, { id: "answer-1", role: "assistant", content: `Готово\n\n\`\`\`html\n${page}\n\`\`\``, createdAt: now, taskId: task }] })), { ok: true });
    const { aiAct } = await vite.ssrLoadModule("/src/lib/mobile/ai.server.ts");
    const { readCopy } = await vite.ssrLoadModule("/src/lib/ai/share-copy.server.ts");
    const token = (url) => { assert.match(url, /^https:\/\/vvvion\.space\/s\/[\w-]{24}$/); return url.split("/").at(-1); };
    const whole = await readCopy(token((await aiAct(owner, { action: "share", chatId: "share-test-chat" })).url));
    assert.equal(whole.messages.length, 4);
    assert.equal(whole.title, "Разговор");
    assert.equal(whole.messages[3].task.steps[0].detail, "факты");
    assert.equal(JSON.stringify(whole).includes("секретная цель"), false);
    assert.equal(whole.host.face, "pebble");
    const one = await readCopy(token((await aiAct(owner, { action: "share", chatId: "share-test-chat", messageId: "answer-1" })).url));
    assert.deepEqual(one.messages.map((item) => item.id), ["question-2", "answer-1"]);
    await said(aiAct(other, { action: "share", chatId: "share-test-chat" }), /не найден/);
    const { projectsAct } = await vite.ssrLoadModule("/src/lib/mobile/projects.server.ts");
    const link = await projectsAct(owner, { action: "share", chatId: "share-test-chat", code: page });
    assert.match(link.url, /^https:\/\/vvvion\.space\/w\/[\w-]{20}$/);
    assert.deepEqual(await projectsAct(owner, { action: "share", chatId: "share-test-chat", code: page }), link, "the link stays the same");
    await said(projectsAct(other, { action: "share", chatId: "share-test-chat", code: page }), /./);
  } finally { await vite.close(); }
});
