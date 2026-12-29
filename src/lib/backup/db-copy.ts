/**
 * A copy of this site's database in another PostgreSQL, by its link.
 *
 * The source is only read, in one snapshot, so the site keeps working meanwhile. On the other side everything happens in
 * one transaction: either the whole copy appears there, checked row by row, or nothing changes at all.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Client, ClientConfig } from "pg";
import { pendingMigrations } from "../../../scripts/migration-plan.mjs";
import { sslNoVerify, withNoVerify } from "../../../scripts/pg-config.mjs";
import { copyWithTools, placeOf, ToolError, toolsMajor } from "./pg-tools.ts";

export type DbLink = { url: string; host: string; port: number; name: string };
export type TargetState = "empty" | "copy" | "other";
export type DbLook = { source: { version: string; bytes: number; tables: number }; target: { version: string; state: TargetState; secure: boolean } };

/** A mistake that the admin can fix: its text is shown as it is. Anything else is reported in general words. */
export class DbCopyError extends Error {}

export function parseDbLink(raw: string): DbLink {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new DbCopyError("Ссылка не читается. Нужна такая: postgresql://пользователь:пароль@адрес:5432/база");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new DbCopyError("Ссылка должна начинаться с postgresql://");
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.hostname || !url.username || !name) throw new DbCopyError("В ссылке должны быть адрес, пользователь и имя базы");
  // node-postgres reads these parameters too, and they would lead the connection past the address that was checked.
  for (const key of [...url.searchParams.keys()]) if (!["sslmode", "channel_binding", "application_name", "connect_timeout"].includes(key)) url.searchParams.delete(key);
  url.searchParams.delete("channel_binding");
  return { url: url.toString(), host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || 5432, name };
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const BASE: ClientConfig = { connectionTimeoutMillis: 15_000, keepAlive: true, application_name: "vvvion-copy" };

/** TLS unless the link says otherwise. A server without TLS is refused: the whole database would travel in the open. */
export function targetConfig(link: DbLink): ClientConfig {
  const mode = new URL(link.url).searchParams.get("sslmode");
  if (mode === "disable") return { ...BASE, connectionString: link.url };
  if (mode === "require" || mode === "verify-full" || mode === "verify-ca") return { ...BASE, connectionString: link.url };
  return { ...BASE, connectionString: withNoVerify(link.url), ssl: { rejectUnauthorized: false } };
}
export function sourceConfig(url: string): ClientConfig {
  return sslNoVerify(url) ? { ...BASE, connectionString: withNoVerify(url), ssl: { rejectUnauthorized: false } } : { ...BASE, connectionString: url };
}

export function explainPg(error: unknown): DbCopyError {
  if (error instanceof DbCopyError) return error;
  const { code = "", message = "" } = (error ?? {}) as { code?: string; message?: string };
  if (/does not support SSL/i.test(message)) return new DbCopyError("Сервер базы не шифрует соединение. Включите на нём SSL или допишите к ссылке ?sslmode=disable, если согласны передать данные открыто");
  if (/certificate|self.signed|altnames/i.test(message)) return new DbCopyError("Сертификат сервера базы не проверяется. Допишите к ссылке ?sslmode=no-verify, если это ваш сервер");
  if (code === "28P01" || code === "28000") return new DbCopyError("Логин или пароль базы не подошли, или вход с этого адреса закрыт");
  if (code === "3D000") return new DbCopyError("Такой базы на сервере нет. Сначала создайте её");
  if (code === "42501") return new DbCopyError("У пользователя базы нет прав создавать таблицы в схеме public");
  if (code === "53100") return new DbCopyError("На сервере базы кончилось место");
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ETIMEDOUT|timeout expired|connection timeout/i.test(`${code} ${message}`)) return new DbCopyError("Сервер базы не отвечает. Проверьте адрес, порт и доступ для IP этого сайта");
  if (/terminat|ECONNRESET|EPIPE|closed/i.test(`${code} ${message}`)) return new DbCopyError("Связь с базой оборвалась. На новой базе ничего не изменилось, начните ещё раз");
  return new DbCopyError(`База ответила ошибкой${code ? ` ${code}` : ""}: ${message.replace(/postgres(ql)?:\/\/\S+/gi, "***").slice(0, 160)}`);
}

const OWN = "not exists (select 1 from pg_depend d where d.objid = c.oid and d.classid = 'pg_class'::regclass and d.deptype = 'e')";
const TABLES = `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and not c.relispartition and ${OWN} order by 1`;

/** Both sides must print and read values the same way, or the text on the way between them would change them. */
const SAME_TEXT = "set local datestyle = 'ISO, YMD'; set local timezone = 'UTC'; set local intervalstyle = 'postgres'; set local bytea_output = 'hex'; set local extra_float_digits = 1; set local statement_timeout = 0; set local lock_timeout = '30s'; set local idle_in_transaction_session_timeout = 0; set local search_path = public";

async function rows<T extends object>(db: Client, text: string, params?: unknown[]): Promise<T[]> {
  return (await db.query<T>(text, params)).rows;
}

async function stateOf(target: Client): Promise<TargetState> {
  const found = await rows<{ name: string }>(target, `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f') and ${OWN}`);
  if (!found.length) return "empty";
  const names = new Set(found.map((row) => row.name));
  return ["_migrations", "user", "members", "backup_jobs"].every((name) => names.has(name)) ? "copy" : "other";
}

/** An advisory lock is shared by all sessions of one database, whatever address they came by. */
async function assertApart(source: Client, target: Client) {
  const key = Math.floor(Math.random() * 2 ** 47);
  await source.query("select pg_advisory_xact_lock($1::bigint)", [key]);
  const [row] = await rows<{ free: boolean }>(target, "select pg_try_advisory_xact_lock($1::bigint) as free", [key]);
  if (!row?.free) throw new DbCopyError("Это та же база, на которой работает сайт. Нужна другая");
}

export type Connect = (config: ClientConfig) => Promise<Client>;
const open: Connect = async (config) => {
  const { default: pg } = await import("pg");
  const db = new pg.Client(config);
  db.on("error", () => undefined);
  await db.connect();
  return db;
};

async function pair<T>(sourceUrl: string, link: DbLink, work: (source: Client, target: Client) => Promise<T>, connect: Connect): Promise<T> {
  let source: Client | undefined;
  let target: Client | undefined;
  try {
    target = await connect(targetConfig(link));
    source = await connect(sourceConfig(sourceUrl));
    await source.query("begin isolation level repeatable read read only");
    await source.query(SAME_TEXT);
    await target.query("begin");
    await target.query(SAME_TEXT);
    await assertApart(source, target);
    const result = await work(source, target);
    await target.query("commit");
    return result;
  } catch (error) {
    throw explainPg(error);
  } finally {
    // Closing the connection rolls back whatever was not committed.
    await Promise.allSettled([source?.end(), target?.end()]);
  }
}

export function lookAtDb(sourceUrl: string, link: DbLink, connect: Connect = open): Promise<DbLook> {
  return pair(sourceUrl, link, async (source, target) => {
    const [from] = await rows<{ version: string; bytes: string; tables: string }>(source, `select current_setting('server_version') as version, pg_database_size(current_database())::text as bytes, (select count(*) from (${TABLES}) t)::text as tables`);
    const [to] = await rows<{ version: string; may: boolean }>(target, "select current_setting('server_version') as version, has_schema_privilege('public', 'create') as may");
    if (!to?.may) throw new DbCopyError("У пользователя базы нет прав создавать таблицы в схеме public");
    return {
      source: { version: from?.version ?? "", bytes: Number(from?.bytes ?? 0), tables: Number(from?.tables ?? 0) },
      target: { version: to.version, state: await stateOf(target), secure: new URL(link.url).searchParams.get("sslmode") !== "disable" },
    };
  }, connect);
}

type Column = { name: string; type: string; notnull: boolean; fallback: string | null; generated: boolean };
const COLUMNS = `select a.attname as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as notnull, pg_get_expr(d.adbin, d.adrelid) as fallback, a.attgenerated <> '' as generated
  from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`;
const columnsOf = (db: Client, table: string) => rows<Column>(db, COLUMNS, [`public.${quote(table)}`]);

/** Tables that no migration describes: left by old versions or made by hand. They go along with their data and keys. */
async function makeTable(source: Client, target: Client, table: string) {
  const columns = await columnsOf(source, table);
  await target.query(`create table public.${quote(table)} (${columns.map((column) =>
    `${quote(column.name)} ${column.type}${column.generated ? ` generated always as (${column.fallback}) stored` : column.fallback && !/nextval\(/i.test(column.fallback) ? ` default ${column.fallback}` : ""}${column.notnull ? " not null" : ""}`).join(", ")})`);
  const keys = await rows<{ name: string; def: string }>(source, "select conname as name, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = $1::regclass and contype in ('p','u')", [`public.${quote(table)}`]);
  for (const key of keys) await target.query(`alter table public.${quote(table)} add constraint ${quote(key.name)} ${key.def}`);
}

/** How the rows went: by the tools of PostgreSQL or by the site itself. */
export type CopyReport = { way: "tools" | "site"; tables: { key: string; source: number; copy: number; diff: number; level: "ok" }[]; rows: number; warnings: string[] };
export type CopyHooks = { step: (key: "db-check" | "db-schema" | "db-data" | "db-verify", percent: number, detail: string) => void; canceled: () => boolean };

const sumOf = (table: string, columns: Column[]) => `select count(*)::text as n, coalesce(sum(hashtextextended(row(${columns.map((column) => `${quote(column.name)}::text`).join(", ")})::text, 0)::numeric), 0)::text as h from public.${quote(table)}`;
const BATCH_BYTES = 1.5 * 1024 * 1024;

export function copyDatabase(sourceUrl: string, link: DbLink, options: { replace: boolean; migrations?: string }, hooks: CopyHooks, connect: Connect = open): Promise<CopyReport> {
  const guard = () => { if (hooks.canceled()) throw new DbCopyError("Копирование отменено. На новой базе ничего не изменилось"); };
  return pair(sourceUrl, link, async (source, target) => {
    const warnings: string[] = [];
    hooks.step("db-check", 30, "Сравниваю базы");
    const state = await stateOf(target);
    if (state === "other") throw new DbCopyError("В этой базе уже есть чужие таблицы. Создайте пустую базу");
    if (state === "copy" && !options.replace) throw new DbCopyError("Там уже лежит копия VVVion. Отметьте «Заменить прежнюю копию» или создайте пустую базу");
    const tables = (await rows<{ name: string }>(source, TABLES)).map((row) => row.name);
    if (!tables.includes("user") || !tables.includes("_migrations")) throw new DbCopyError("Исходная база не похожа на базу сайта");
    if (state === "copy") {
      for (const { name } of await rows<{ name: string }>(target, TABLES)) await target.query(`drop table if exists public.${quote(name)} cascade`);
      for (const { sql } of await rows<{ sql: string }>(target, `select format('drop %s if exists %s cascade', case p.prokind when 'p' then 'procedure' else 'function' end, p.oid::regprocedure) as sql from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')`)) await target.query(sql);
    }
    hooks.step("db-check", 100, "Базы разные, место свободно");

    // The schema comes from the same files that built the source, so its triggers, functions and indexes are the same.
    const dir = options.migrations ?? join(process.cwd(), "migrations");
    const applied = new Set((await rows<{ name: string }>(source, "select name from _migrations")).map((row) => row.name));
    const plan = pendingMigrations(await readdir(dir), []).filter((item) => applied.has(item.name));
    await target.query("create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const [index, item] of plan.entries()) {
      guard();
      await target.query(await readFile(join(dir, item.name), "utf8"));
      await target.query("select set_config('search_path', 'public', true)");
      hooks.step("db-schema", Math.round(((index + 1) / plan.length) * 90), `Обновление ${index + 1} из ${plan.length}`);
    }
    await target.query(SAME_TEXT);
    let there = new Set((await rows<{ name: string }>(target, TABLES)).map((row) => row.name));
    const strange = tables.filter((name) => !there.has(name));
    for (const name of strange) await makeTable(source, target, name);
    if (strange.length) warnings.push(`Таблицы вне обновлений сайта скопированы упрощённо: ${strange.slice(0, 8).join(", ")}`);
    there = new Set((await rows<{ name: string }>(target, TABLES)).map((row) => row.name));

    // Links between tables come back after the data, and the database itself checks every one of them then.
    const links = await rows<{ rel: string; name: string; def: string }>(target, "select conrelid::regclass::text as rel, conname as name, pg_get_constraintdef(oid) as def from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and conparentid = 0");
    for (const item of links) await target.query(`alter table ${item.rel} drop constraint ${quote(item.name)}`);
    for (const name of there) await target.query(`alter table public.${quote(name)} disable trigger user`);
    await target.query(`truncate ${[...there].map((name) => `public.${quote(name)}`).join(", ")}`);
    hooks.step("db-schema", 100, `Таблиц: ${there.size}`);

    const sizes = new Map((await rows<{ name: string; bytes: string }>(source, `select t.name, pg_total_relation_size(('public.' || quote_ident(t.name))::regclass)::text as bytes from (${TABLES}) t`)).map((row) => [row.name, Number(row.bytes)]));
    const whole = [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0) || 1;
    const counts = new Map<string, number>();
    const shapes = new Map<string, Column[]>();
    let passed = 0;
    let total = 0;
    for (const table of tables) {
      guard();
      const mine = await columnsOf(source, table);
      const theirs = new Map((await columnsOf(target, table)).map((column) => [column.name, column]));
      const lost = mine.filter((column) => !theirs.has(column.name));
      if (lost.length) throw new DbCopyError(`В таблице ${table} есть неизвестные колонки: ${lost.map((column) => column.name).join(", ")}`);
      const columns = mine.filter((column) => !column.generated && !theirs.get(column.name)?.generated);
      shapes.set(table, columns);
      const [info] = await rows<{ n: string }>(source, `select count(*)::text as n from public.${quote(table)}`);
      const count = Number(info?.n ?? 0);
      counts.set(table, count);
      const bytes = sizes.get(table) ?? 0;
      if (count && columns.length) {
        const page = Math.max(1, Math.min(1000, Math.floor(BATCH_BYTES / Math.max(1, bytes / count))));
        const names = columns.map((column) => quote(column.name)).join(", ");
        await source.query(`declare vv_copy no scroll cursor for select ${columns.map((column, index) => `${quote(column.name)}::text as c${index}`).join(", ")} from public.${quote(table)}`);
        const insert = `insert into public.${quote(table)} (${names}) overriding system value select ${columns.map((column, index) => `t.c${index}::${column.type}`).join(", ")} from unnest(${columns.map((_, index) => `$${index + 1}::text[]`).join(", ")}) as t(${columns.map((_, index) => `c${index}`).join(", ")})`;
        for (let done = 0; ;) {
          guard();
          const { rows: part } = await source.query<(string | null)[]>({ text: `fetch ${page} from vv_copy`, rowMode: "array" });
          if (!part.length) break;
          await target.query(insert, columns.map((_, index) => part.map((row) => row[index] ?? null)));
          done += part.length;
          total += part.length;
          hooks.step("db-data", Math.min(99, Math.round(((passed + bytes * Math.min(1, done / count)) / whole) * 100)), `${table}: ${done} из ${count}`);
        }
        await source.query("close vv_copy");
      }
      passed += bytes;
    }
    hooks.step("db-data", 100, `Строк: ${total}`);

    for (const seq of await rows<{ name: string; last: string | null; called: boolean }>(source, "select sequencename as name, last_value::text as last, last_value is not null as called from pg_sequences where schemaname = 'public'")) {
      if (seq.last !== null) await target.query("select setval(to_regclass($1), $2::bigint, true) where to_regclass($1) is not null", [`public.${quote(seq.name)}`, seq.last]);
    }
    for (const item of links) { guard(); await target.query(`alter table ${item.rel} add constraint ${quote(item.name)} ${item.def}`); }
    for (const name of there) await target.query(`alter table public.${quote(name)} enable trigger user`);

    // Not only the number of rows: a sum of hashes of their contents has to be the same on both sides.
    const report: CopyReport["tables"] = [];
    for (const [index, table] of tables.entries()) {
      guard();
      const columns = shapes.get(table) ?? [];
      const sum = sumOf(table, columns);
      const [[a], [b]] = await Promise.all([rows<{ n: string; h: string }>(source, sum), rows<{ n: string; h: string }>(target, sum)]);
      if (!a || !b || a.n !== b.n || a.h !== b.h) throw new DbCopyError(`Таблица ${table} не сошлась: ${a?.n} и ${b?.n} строк. На новой базе ничего не изменилось`);
      report.push({ key: table, source: Number(a.n), copy: Number(b.n), diff: 0, level: "ok" });
      hooks.step("db-verify", Math.round(((index + 1) / tables.length) * 100), `Сверено таблиц: ${index + 1} из ${tables.length}`);
    }
    report.sort((x, y) => y.source - x.source);
    guard();
    return { way: "site", tables: report, rows: total, warnings };
  }, connect);
}

/**
 * The same copy by pg_dump and psql: faster, with every object of the schema as it is. The rules do not change: one moment of the
 * source, one transaction there, and a comparison of every table before it is committed.
 */
export async function copyByTools(sourceUrl: string, link: DbLink, options: { replace: boolean }, hooks: CopyHooks, connect: Connect = open): Promise<CopyReport> {
  let source: Client | undefined, target: Client | undefined;
  const guard = () => { if (hooks.canceled()) throw new DbCopyError("Копирование отменено. На новой базе ничего не изменилось"); };
  try {
    hooks.step("db-check", 20, "Сравниваю базы");
    target = await connect(targetConfig(link));
    source = await connect(sourceConfig(sourceUrl));
    await source.query("begin isolation level repeatable read read only");
    await source.query(SAME_TEXT);
    await target.query("begin");
    await assertApart(source, target);
    const state = await stateOf(target);
    if (state === "other") throw new DbCopyError("В этой базе уже есть чужие таблицы. Создайте пустую базу");
    if (state === "copy" && !options.replace) throw new DbCopyError("Там уже лежит копия VVVion. Отметьте «Заменить прежнюю копию» или создайте пустую базу");
    const tables = (await rows<{ name: string }>(source, TABLES)).map((row) => row.name);
    if (!tables.includes("user") || !tables.includes("_migrations")) throw new DbCopyError("Исходная база не похожа на базу сайта");
    const before: string[] = [];
    if (state === "copy") {
      for (const { name } of await rows<{ name: string }>(target, TABLES)) before.push(`drop table if exists public.${quote(name)} cascade;`);
      for (const { sql } of await rows<{ sql: string }>(target, `select format('drop %s if exists %s cascade;', case p.prokind when 'p' then 'procedure' else 'function' end, p.oid::regprocedure) as sql from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
        union all select format('drop type if exists public.%I cascade;', t.typname) from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e','d')
        union all select format('drop sequence if exists public.%I cascade;', c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a','i'))`)) before.push(sql);
    }
    // The tables there must be free for the tools.
    await target.query("rollback");
    const [{ id: snapshot }] = await rows<{ id: string }>(source, "select pg_export_snapshot() as id") as [{ id: string }];
    const [{ bytes }] = await rows<{ bytes: string }>(source, `select coalesce(sum(pg_table_size(('public.' || quote_ident(t.name))::regclass)), 0)::text as bytes from (${TABLES}) t`) as [{ bytes: string }];
    const whole = Math.max(1, Number(bytes));
    hooks.step("db-check", 100, "Базы разные, место свободно");
    hooks.step("db-schema", 100, `Таблиц: ${tables.length}, способ: pg_dump`);
    const report: CopyReport["tables"] = [];
    let total = 0, told = 0;
    const from = source;
    await copyWithTools({
      source: placeOf(sourceUrl, "source"), target: placeOf(link.url, "target"), snapshot, before, canceled: hooks.canceled,
      sent: (sent) => { if (sent - told < 2_000_000) return; told = sent; hooks.step("db-data", Math.min(99, Math.round((sent / whole) * 100)), `Передано ${Math.round(sent / 1024 ** 2)} МБ`); },
      check: async (ask) => {
        hooks.step("db-data", 100, `Передано ${Math.max(1, Math.round(told / 1024 ** 2))} МБ`);
        await ask(`${SAME_TEXT};`);
        for (const [index, table] of tables.entries()) {
          guard();
          const sum = sumOf(table, (await columnsOf(from, table)).filter((column) => !column.generated));
          const [[a], there] = await Promise.all([rows<{ n: string; h: string }>(from, sum), ask(`${sum};`)]);
          const [n, h] = there.split("|");
          if (!a || a.n !== n || a.h !== h) throw new DbCopyError(`Таблица ${table} не сошлась: ${a?.n} и ${n} строк. На новой базе ничего не изменилось`);
          total += Number(a.n);
          report.push({ key: table, source: Number(a.n), copy: Number(n), diff: 0, level: "ok" });
          hooks.step("db-verify", Math.round(((index + 1) / tables.length) * 100), `Сверено таблиц: ${index + 1} из ${tables.length}`);
        }
      },
    });
    report.sort((x, y) => y.source - x.source);
    return { way: "tools", tables: report, rows: total, warnings: [] };
  } catch (error) {
    if (hooks.canceled()) throw new DbCopyError("Копирование отменено. На новой базе ничего не изменилось");
    if (error instanceof ToolError) throw new DbCopyError(`Копия не прошла: ${error.message.replace(/postgres(ql)?:\/\/\S+/gi, "***").replace(/^(psql|pg_dump):\s*(<stdin>:\d+:\s*)?(error|ERROR):\s*/i, "").slice(0, 180)}. На новой базе ничего не изменилось`);
    throw explainPg(error);
  } finally { await Promise.allSettled([source?.end(), target?.end()]); }
}

/** The tools of PostgreSQL where they fit both servers, else the way of the site. */
export async function copyBest(sourceUrl: string, link: DbLink, options: { replace: boolean }, hooks: CopyHooks): Promise<CopyReport> {
  const have = await toolsMajor();
  if (have) {
    const look = await lookAtDb(sourceUrl, link);
    const [from, to] = [Number.parseInt(look.source.version, 10), Number.parseInt(look.target.version, 10)];
    // A dump for an older server may hold what it does not know: there the site copies by itself.
    if (have >= Math.max(from, to) && to >= from) return copyByTools(sourceUrl, link, options, hooks);
  }
  return copyDatabase(sourceUrl, link, options, hooks);
}
