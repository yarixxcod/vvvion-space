import { getSql } from "@/lib/db";
import { AGENT_CORE } from "./agent-prompt";

const MAX_LENGTH = 12_000;
type Row = { prompt: string | null; revision: string };

function describe(row: Row) {
  return {
    prompt: row.prompt ?? AGENT_CORE,
    defaultPrompt: AGENT_CORE,
    customized: row.prompt !== null,
    maxLength: MAX_LENGTH,
    revision: row.revision,
  };
}

/** A fresh read per generation: all replicas and mirrors apply saves immediately. */
export async function readEngineeringOverride() {
  const sql = await getSql();
  const [row] = await sql<{ prompt: string | null }>`
    select prompt from agent_engineering_prompt where id = 1
  `;
  return row?.prompt ?? null;
}

export async function readEngineeringSettings() {
  const sql = await getSql();
  const [row] = await sql<Row>`
    select prompt, revision::text as revision from agent_engineering_prompt where id = 1
  `;
  if (!row) throw new Error("Настройка системного промпта не найдена.");
  return describe(row);
}

export function engineeringInput(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Некорректные данные.");
  const { prompt, revision } = value as Record<string, unknown>;
  if (typeof revision !== "string" || !/^(0|[1-9][0-9]{0,17})$/.test(revision)) {
    throw new Error("Обновите страницу перед сохранением.");
  }
  if (prompt === null) return { prompt, revision };
  if (
    typeof prompt !== "string" ||
    prompt.length > MAX_LENGTH ||
    /(?![\t\r\n])\p{Cc}/u.test(prompt)
  ) {
    throw new Error(
      "Системный промпт должен содержать не более 12 000 символов и не включать управляющие знаки.",
    );
  }
  const text = prompt.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("Введите текст или восстановите стандартный промпт.");
  return { prompt: text, revision };
}

export async function writeEngineeringSettings(input: ReturnType<typeof engineeringInput>) {
  const sql = await getSql();
  const [row] = await sql<Row>`
    update agent_engineering_prompt
    set prompt = ${input.prompt}, revision = revision + 1, updated_at = now()
    where id = 1 and revision::text = ${input.revision}
    returning prompt, revision::text as revision
  `;
  if (!row)
    throw new Error("Другой администратор уже изменил промпт. Нажмите «Обновить» и повторите.");
  return describe(row);
}
