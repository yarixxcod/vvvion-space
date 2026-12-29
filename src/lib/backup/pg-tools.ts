import { execFile, spawn } from "node:child_process";
import { Transform } from "node:stream";

/**
 * The tools of PostgreSQL itself: pg_dump gives a stream, psql on the other side takes it, both inside one transaction there.
 * Nothing touches the disk of this server, and the password travels only in the environment of the processes.
 */
export type PgPlace = { env: Record<string, string> };

/** The same meaning of sslmode as node-postgres has: "require" there checks the certificate. */
export function placeOf(raw: string, side: "source" | "target"): PgPlace {
  const url = new URL(raw), asked = url.searchParams.get("sslmode") ?? "";
  const loose = asked === "no-verify" || /^(1|true|yes)$/i.test((process.env.DATABASE_SSL_NO_VERIFY ?? "").trim()) && side === "source";
  const mode = asked === "disable" ? "disable" : loose ? "require" : ["require", "verify-ca", "verify-full"].includes(asked) ? "verify-full" : side === "target" ? "require" : "prefer";
  return { env: {
    PGHOST: url.hostname.replace(/^\[|\]$/g, ""), PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")), PGSSLMODE: mode, PGCONNECT_TIMEOUT: "15", PGAPPNAME: "vvvion-copy", PGOPTIONS: "",
    ...(mode === "verify-full" ? { PGSSLROOTCERT: "system" } : {}),
  } };
}

/** The version of the tools in this image; 0: there are none. */
export function toolsMajor(): Promise<number> {
  const ask = (name: string) => new Promise<number>((done) => { execFile(name, ["--version"], { timeout: 5_000 }, (error, out) => done(error ? 0 : Number(/(\d+)(?:\.|$|\s|beta|rc)/.exec(out)?.[1]) || 0)); });
  return Promise.all([ask("pg_dump"), ask("psql")]).then(([dump, psql]) => Math.min(dump, psql));
}

const NEEDLESS = /^(?:SET (?:transaction_timeout|event_triggers) = .*|CREATE SCHEMA public);$/gm;
/** Settings that an older server does not know and the schema that every database has would stop the whole copy. */
export function olderServer(): Transform {
  let rest = "", head = true;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (!head) { done(null, chunk); return; }
      rest += chunk.toString("latin1");
      // The settings stand in the first lines; the data after them goes through untouched.
      const end = rest.search(/\nCREATE (?!SCHEMA )/);
      if (end < 0 && rest.length < 65_536) { done(); return; }
      head = false;
      const cut = end < 0 ? rest.length : end;
      done(null, Buffer.from(rest.slice(0, cut).replace(NEEDLESS, "") + rest.slice(cut), "latin1"));
    },
    flush(done) { done(null, head ? Buffer.from(rest.replace(NEEDLESS, ""), "latin1") : undefined); },
  });
}

export type ToolCopy = {
  source: PgPlace; target: PgPlace;
  /** The moment of the source that everything is read at. */
  snapshot: string;
  /** What to clear on the other side first, in the same transaction. */
  before: string[];
  sent: (bytes: number) => void;
  canceled: () => boolean;
  /** Runs when all the data is there and nothing is committed yet. A refusal here takes everything back. */
  check: (ask: (sql: string) => Promise<string>) => Promise<void>;
};
export class ToolError extends Error {}
/** The line that names the trouble, not the arrow under it. */
const reason = (text: string) => { const lines = text.split("\n").map((line) => line.trim()).filter(Boolean); return lines.find((line) => /\b(?:error|fatal|panic):/i.test(line)) ?? lines.at(-1) ?? ""; };

export async function copyWithTools(job: ToolCopy): Promise<void> {
  const base = { PATH: process.env.PATH ?? "", LANG: "C.UTF-8", HOME: "/tmp" } as NodeJS.ProcessEnv;
  const psql = spawn("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], { env: { ...base, ...job.target.env }, stdio: ["pipe", "pipe", "pipe"] });
  let answers = "", problem = "", dumpProblem = "", waiting: { mark: string; done: (text: string) => void; fail: (error: Error) => void } | null = null, over: number | null = null;
  const look = () => {
    if (!waiting) return;
    const at = answers.indexOf(waiting.mark);
    if (at >= 0) { const { done } = waiting, text = answers.slice(0, at).trim(); answers = answers.slice(at + waiting.mark.length); waiting = null; done(text); }
    else if (over !== null) { const { fail } = waiting; waiting = null; fail(new ToolError(reason(problem) || "psql остановился")); }
  };
  psql.stdout.setEncoding("utf8").on("data", (text: string) => { answers += text; look(); });
  psql.stderr.setEncoding("utf8").on("data", (text: string) => { problem = (problem + text).slice(-8_000); });
  psql.stdin.on("error", () => undefined);
  const closed = new Promise<number>((done) => { psql.on("error", (error) => { problem ||= error.message; over = 1; look(); done(1); }); psql.on("close", (code) => { over = code ?? 1; look(); done(over); }); });
  let n = 0;
  const ask = (sql: string) => new Promise<string>((done, fail) => {
    const mark = `\nVVVION-${process.pid}-${n += 1}\n`;
    waiting = { mark, done, fail };
    if (over !== null) { look(); return; }
    // The first line keeps the mark apart from the last row of the answer.
    psql.stdin.write(`${sql}\n\\echo\n\\echo ${mark.trim()}\n`);
  });
  const dump = { child: null as ReturnType<typeof spawn> | null };
  const watch = setInterval(() => { if (job.canceled()) { dump.child?.kill(); psql.kill(); } }, 1_000);
  try {
    await ask(["begin;", ...job.before].join("\n"));
    const child = spawn("pg_dump", ["--format=plain", "--schema=public", "--no-owner", "--no-acl", "--no-comments", "--no-publications", "--no-subscriptions", "--no-security-labels", "--no-tablespaces", "--encoding=UTF8", `--snapshot=${job.snapshot}`], { env: { ...base, ...job.source.env }, stdio: ["ignore", "pipe", "pipe"] });
    dump.child = child;
    child.stderr.setEncoding("utf8").on("data", (text: string) => { dumpProblem = (dumpProblem + text).slice(-8_000); });
    let bytes = 0;
    const older = olderServer();
    older.on("data", (chunk: Buffer) => { bytes += chunk.length; job.sent(bytes); });
    const code = await new Promise<number>((done) => {
      child.on("error", (error) => { dumpProblem ||= error.message; done(1); });
      void closed.then(() => { child.kill(); });
      child.stdout.pipe(older).pipe(psql.stdin, { end: false });
      let finished = false, exit: number | null = null;
      const both = () => { if (finished && exit !== null) done(exit); };
      older.on("end", () => { finished = true; both(); });
      child.on("close", (value) => { exit = value ?? 1; if (exit !== 0 || over !== null) done(exit || 1); else both(); });
    });
    if (over !== null) throw new ToolError(reason(problem) || "psql остановился");
    if (code !== 0) throw new ToolError(reason(dumpProblem) || "pg_dump остановился");
    await ask("reset all;");
    await job.check(ask);
    if (job.canceled()) throw new ToolError("canceled");
    await ask("commit;");
    psql.stdin.end("\\q\n");
    if (await closed) throw new ToolError(reason(problem) || "psql остановился");
  } finally {
    clearInterval(watch);
    dump.child?.kill();
    // Without a commit the server takes everything back.
    if (over === null) psql.kill();
  }
}
