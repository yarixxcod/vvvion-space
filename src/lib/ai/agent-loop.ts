import { replyHitLimit } from "./reply-limit.ts";

export const AGENT_GUIDE = `Режим файлового агента включён пользователем. Сайт, лендинг и веб-проект сохраняй одним вызовом save_files: папка и все файлы сразу. Скрипт, Python, JSON, YAML, конфиг и код для копипаста пиши в ответ целиком и на Диск не клади, пока человек прямо не попросил сохранить. Не останавливайся после папки и не пиши код сайта вместо вызова. Оригиналы не удаляй и не перезаписывай. Если не хватает одного факта, задай один короткий вопрос.`;

type Call = { id: string; name: string; args: string };
const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/;

export function plainAgentReply(text: string): { answer?: string; call?: Call } | null {
  const clean = text
    .trim()
    .replace(/^```(?:json|tool_call|tool)?\s*\n?([\s\S]*?)\n?```$/, "$1")
    .trim();
  const direct = readAgentJson(clean);
  if (direct) return direct;
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start >= 0 && end > start) return readAgentJson(clean.slice(start, end + 1));
  return null;
}

function readAgentJson(clean: string): { answer?: string; call?: Call } | null {
  try {
    const parsed = JSON.parse(clean);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const row = parsed as Record<string, unknown>;
    if (typeof row.answer === "string" && !row.tool && !row.name && !row.function)
      return { answer: row.answer };
    const call = callFromRecord(row);
    return call ? { call } : null;
  } catch {
    /* Invalid protocol is repaired by the next turn, never executed. */
  }
  return null;
}

function callFromRecord(row: Record<string, unknown>): Call | null {
  const nested =
    row.function && typeof row.function === "object" && !Array.isArray(row.function)
      ? (row.function as Record<string, unknown>)
      : null;
  const nameRaw =
    typeof row.tool === "string"
      ? row.tool
      : typeof row.name === "string"
        ? row.name
        : typeof nested?.name === "string"
          ? nested.name
          : "";
  const name = nameRaw.trim();
  if (!TOOL_NAME.test(name)) return null;
  const nestedArgs = nested ? "arguments" in nested || "input" in nested : false;
  const hasArgs =
    "arguments" in row ||
    "args" in row ||
    "input" in row ||
    "tool" in row ||
    "function" in row ||
    nestedArgs;
  if (!hasArgs) return null;
  const argsSource =
    row.arguments ?? row.args ?? nested?.arguments ?? nested?.input ?? row.input ?? {};
  let args = "{}";
  if (typeof argsSource === "string") args = argsSource || "{}";
  else if (argsSource && typeof argsSource === "object" && !Array.isArray(argsSource)) {
    try {
      args = JSON.stringify(argsSource);
    } catch {
      return null;
    }
  } else if (argsSource !== undefined && typeof argsSource !== "object") return null;
  const limit = /^(save_my_text|write_my_file|save_files|edit_my_file)$/.test(name)
    ? 110_000
    : 8_000;
  const id =
    typeof row.id === "string" && row.id.trim()
      ? row.id.trim().slice(0, 80)
      : `json_${crypto.randomUUID()}`;
  return { id, name: name.slice(0, 80), args: args.slice(0, limit) || "{}" };
}

function qwenCall(body: string): Call | null {
  const found = /<function=([A-Za-z][A-Za-z0-9_.:-]{0,79})>/i.exec(body);
  const name = found?.[1];
  if (!name) return null;
  const args: Record<string, string> = {};
  for (const match of body.matchAll(/<parameter=([A-Za-z0-9_]+)>\s*([\s\S]*?)\s*<\/parameter>/gi)) {
    const key = match[1];
    if (key) args[key] = match[2] ?? "";
  }
  return callFromRecord({ name, arguments: args });
}

function callFromBlock(body: string): Call | null {
  const xml = qwenCall(body);
  if (xml) return xml;
  return plainAgentReply(body)?.call ?? null;
}

/** Tool calls that smaller and Chinese models write into the message instead of tool_calls. */
export function embeddedToolCalls(text: string): Call[] {
  const calls: Call[] = [];
  const take = (body: string) => {
    const call = callFromBlock(body);
    if (call && calls.length < 6) calls.push(call);
  };
  // Some providers emit DSML-style tool invocations as assistant text rather than tool_calls.
  // Execute only explicitly named tools; the agent pack still checks that the name is registered.
  for (const match of text.matchAll(
    /<\s*\|\s*DSML\s*\|\s*invoke\s+name\s*=\s*["']([A-Za-z][A-Za-z0-9_.:-]{0,79})["']\s*>/gi,
  )) {
    if (calls.length >= 6) break;
    const name = match[1];
    const rest = text.slice((match.index ?? 0) + match[0].length);
    const end = /<\s*\/\s*\|\s*DSML\s*\|\s*invoke\s*>/i.exec(rest);
    if (!end) continue;
    const body = rest.slice(0, end.index).trim();
    const parsed = body ? plainAgentReply(body) : null;
    const args = parsed?.call?.args || (body.startsWith("{") ? body : "{}");
    if (args.length > 8000) continue;
    try {
      const decoded = JSON.parse(args);
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) continue;
      calls.push({ id: `dsml_${crypto.randomUUID()}`, name, args: JSON.stringify(decoded) });
    } catch {
      /* malformed pseudo-call is not executed */
    }
  }
  if (calls.length) return calls;
  for (const block of text.matchAll(
    new RegExp(String.raw`<tool_call>([\s\S]*?)</tool_call>`, "gi"),
  ))
    take(block[1] ?? "");
  if (calls.length) return calls;
  for (const fence of text.matchAll(/```(?:json|tool_call|tool)?\s*([\s\S]*?)```/gi))
    take(fence[1] ?? "");
  if (calls.length) return calls;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("```")) {
    const whole = plainAgentReply(trimmed);
    if (whole?.call) return [whole.call];
  }
  return [];
}

export function toolCallsFromMessage(message: unknown): Call[] {
  if (!message || typeof message !== "object") return [];
  const row = message as Record<string, unknown>;
  const raw: unknown[] = [];
  if (Array.isArray(row.tool_calls)) raw.push(...row.tool_calls);
  if (row.function_call && typeof row.function_call === "object") raw.push(row.function_call);
  if (Array.isArray(row.content)) {
    for (const part of row.content) {
      if (!part || typeof part !== "object") continue;
      const item = part as Record<string, unknown>;
      if (item.type === "tool_use" || item.type === "function_call" || item.functionCall)
        raw.push(item.functionCall ?? item);
    }
  }
  const calls: Call[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const call = callFromRecord(item as Record<string, unknown>);
    if (call) calls.push(call);
    if (calls.length >= 6) break;
  }
  return calls;
}

export function parseToolArguments(value: string): Record<string, unknown> | null {
  try {
    const args = JSON.parse(value);
    return args && typeof args === "object" && !Array.isArray(args) ? args : null;
  } catch {
    return null;
  }
}

type AgentWire = {
  role: string;
  content: string | import("./types").ChatPart[] | null;
  tool_calls?: unknown;
  reasoning_content?: string;
  tool_call_id?: string;
};
type AgentUsage = import("./types").Usage;
type AgentResult = { text: string; reason: string; usage?: AgentUsage; truncated?: boolean };

/** Bounded execution shared by native tools and the JSON adapter used by smaller models. */
export async function runAgentLoop(options: {
  wire: AgentWire[];
  payload: Record<string, unknown>;
  send: (
    payload: Record<string, unknown>,
  ) => Promise<{ failed: boolean; response: Response; plainTools?: boolean; secret?: string }>;
  invoke: (name: string, args: unknown) => Promise<string>;
  split: (body: Record<string, unknown>) => { text: string; reason: string };
  calls: (body: Record<string, unknown>) => Call[];
  usage: (body: unknown) => AgentUsage | undefined;
  signal: AbortSignal;
  writeRequested?: boolean;
  filesRequested?: boolean;
  hasChanges: () => boolean;
  hasFiles?: () => boolean;
  onStep?: (secret?: string) => void;
  onProgress?: (step: {
    id: string;
    tool: string;
    label: string;
    detail?: string;
    status: "running" | "done" | "error";
  }) => void;
  forcePlain?: () => void;
  afterTools?: () => void;
}): Promise<AgentResult | null> {
  const { wire, signal } = options;
  let repaired = 0;
  let lastToolError = "";
  let lastMemoryResult: { name: string; data: Record<string, unknown> } | null = null;
  let releaseAnswer = false;
  const memoryReceipts: { name: string; data: Record<string, unknown> }[] = [];
  const memoryAnswer = (): AgentResult | null => {
    const saves = memoryReceipts.filter(
      (r) => r.name === "memory_save" && r.data.saved === true,
    ).length;
    const forgotten = memoryReceipts
      .filter((r) => r.name === "memory_forget")
      .reduce((n, r) => n + (typeof r.data.forgotten === "number" ? r.data.forgotten : 0), 0);
    const lines: string[] = [];
    if (saves) lines.push("Факты сохранены в VVVion Memory.");
    if (forgotten > 0) lines.push(`Удалено записей из VVVion Memory: ${forgotten}.`);
    if (!lines.length) {
      const listed = [...memoryReceipts].reverse().find((r) => r.name === "memory_list");
      if (listed && Array.isArray(listed.data.entries)) {
        const entries = listed.data.entries.filter((v): v is string => typeof v === "string");
        lines.push(
          entries.length
            ? "Вот что я помню о тебе:\n" + entries.map((v) => `• ${v}`).join("\n")
            : "В VVVion Memory пока нет сохранённых фактов.",
        );
      }
    }
    if (!lines.length) return null;
    if (lastToolError) lines.push("Часть действий не выполнена: " + lastToolError);
    lines.push(
      "Модель не смогла продолжить ответ. Подтверждённые результаты памяти сохранены; остальные части запроса могли остаться без ответа.",
    );
    return { text: lines.join("\n\n"), reason: "", usage };
  };
  const usage: AgentUsage = {};
  const note = (
    id: string,
    label: string,
    status: "running" | "done" | "error",
    tool = "plan",
    detail?: string,
  ) => {
    options.onProgress?.({ id, tool, label, detail, status });
  };
  const salvage = async (text: string): Promise<string | null> => {
    if (options.hasFiles?.()) return null;
    const files = filesFromAnswer(text);
    if (!files.length) return null;
    const folder = folderTitle(files);
    const detail = files.map((file) => file.path).join(", ");
    note("salvage", `Сохраняю проект «${folder}»`, "running", "save_files", detail);
    let raw = "";
    try {
      raw = await options.invoke("save_files", { folder, files });
    } catch {
      note("salvage", `Сохраняю проект «${folder}»`, "error", "save_files", detail);
      return null;
    }
    let saved = 0;
    let errorText = "";
    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        files?: Array<{ saved?: boolean; error?: string }>;
      };
      if (typeof parsed.error === "string") errorText = parsed.error;
      saved = parsed.files?.filter((file) => file.saved).length ?? 0;
      if (!saved && !errorText) errorText = parsed.files?.find((file) => file.error)?.error || "";
    } catch {
      errorText = "Не сохранилось";
    }
    note("salvage", `Сохраняю проект «${folder}»`, saved ? "done" : "error", "save_files", detail);
    if (!saved) {
      lastToolError = (errorText || "Не сохранилось").slice(0, 300);
      return null;
    }
    lastToolError = "";
    return `Сайт сохранён на диске, папка «${folder}».`;
  };
  for (let round = 0; round < 24; round++) {
    signal.throwIfAborted();
    note(
      "plan",
      round === 0
        ? "Думаю над задачей"
        : options.filesRequested || options.writeRequested || options.hasChanges()
          ? "Продолжаю сборку"
          : "Продолжаю",
      "running",
    );
    // Keep identifiers and receipts while limiting repeated document text in smaller contexts.
    const oldTools = wire
      .map((item, index) => (item.role === "tool" ? index : -1))
      .filter((index) => index >= 0)
      .slice(0, -2);
    for (const index of oldTools) {
      const item = wire[index];
      if (typeof item.content !== "string" || item.content.length <= 1600) continue;
      try {
        const result = JSON.parse(item.content);
        if (typeof result.text === "string" && result.text.length > 800) {
          result.text = result.text.slice(0, 800);
          result.context_compacted = true;
          result.note =
            "Старая часть текста сокращена для контекста. При необходимости перечитай её по id и offset.";
          item.content = JSON.stringify(result);
        }
      } catch {
        /* External tool result formats remain unchanged. */
      }
    }
    const sent: Record<string, unknown> = {
      ...options.payload,
      messages: wire,
      // A forced tool call cannot be the final answer. Once the files exist, or the tool says to stop, let the model speak or ask.
      ...(options.payload.tool_choice === "required" &&
      (releaseAnswer || (options.hasChanges() && (!options.filesRequested || options.hasFiles?.())))
        ? { tool_choice: "auto" }
        : {}),
    };
    let attempt: Awaited<ReturnType<typeof options.send>>;
    try {
      attempt = await options.send(sent);
    } catch (error) {
      signal.throwIfAborted();
      const recovered = memoryAnswer();
      if (recovered) return recovered;
      throw error;
    }
    if (attempt.failed) break;
    options.onStep?.(attempt.secret);
    const parsed = (await attempt.response.json()) as Record<string, unknown>;
    const spent = options.usage(parsed.usage);
    for (const key of [
      "prompt_tokens",
      "completion_tokens",
      "total_tokens",
      "reasoning_tokens",
    ] as const)
      if (spent?.[key]) usage[key] = (usage[key] ?? 0) + spent[key];
    const parts = options.split(parsed);
    // DeepSeek requires its exact reasoning_content back with subsequent tool requests.
    const choice = Array.isArray(parsed.choices) ? parsed.choices[0] : null;
    const message =
      choice && typeof choice === "object"
        ? (choice as { message?: { reasoning_content?: unknown } }).message
        : undefined;
    const reasoning =
      typeof message?.reasoning_content === "string" ? message.reasoning_content : parts.reason;
    const assistantReason =
      reasoning !== undefined && (reasoning || typeof message?.reasoning_content === "string")
        ? { reasoning_content: reasoning }
        : {};
    const finish = finishReason(parsed);
    let calls = options.calls(parsed);
    if (!calls.length) calls = embeddedToolCalls(`${parts.text}\n${parts.reason}`);
    // The receipt is assigned by an awaited tool callback; expose that mutation to TypeScript.
    const memoryReceipt = lastMemoryResult as {
      name: string;
      data: Record<string, unknown>;
    } | null;
    if (!calls.length && memoryReceipt && /^\s*\{/.test(parts.text)) {
      try {
        const reply = JSON.parse(parts.text.trim()) as Record<string, unknown>;
        if (
          reply &&
          typeof reply === "object" &&
          ("ok" in reply ||
            "saved" in reply ||
            "forgotten" in reply ||
            "entries" in reply ||
            "old_text" in reply)
        ) {
          if (memoryReceipt.name === "memory_save" && memoryReceipt.data.saved === true)
            parts.text = "Запомнил. Факт добавлен в VVVion Memory.";
          else if (
            memoryReceipt.name === "memory_forget" &&
            typeof memoryReceipt.data.forgotten === "number"
          )
            parts.text =
              Number(memoryReceipt.data.forgotten) > 0
                ? "Удалил выбранный факт из VVVion Memory."
                : "Совпадающих фактов в VVVion Memory не найдено.";
          else if (memoryReceipt.name === "memory_list") {
            const entries = memoryReceipt.data.entries;
            parts.text =
              Array.isArray(entries) && entries.length
                ? "Вот что я помню о тебе:\n" +
                  entries
                    .filter((v): v is string => typeof v === "string")
                    .map((v) => "• " + v)
                    .join("\n")
                : "Пока в VVVion Memory нет сохранённых фактов.";
          }
        }
      } catch {
        /* normal prose is unchanged */
      }
    }
    const readableMemoryReply =
      memoryReceipts.length > 0 &&
      !options.filesRequested &&
      !options.writeRequested &&
      parts.text.trim() &&
      !parts.text.trim().startsWith("{");
    if (!calls.length && attempt.plainTools && !readableMemoryReply) {
      const reply = plainAgentReply(parts.text);
      if (reply?.call) calls = [reply.call];
      else if (reply?.answer !== undefined) parts.text = reply.answer;
      else {
        const missing = Boolean(options.filesRequested) && !(options.hasFiles?.() ?? true);
        const saved = missing ? await salvage(parts.text) : null;
        if (saved) return { text: saved, reason: "", usage };
        if (repaired >= 3) parts.text = parts.text.trim();
        else {
          repaired += 1;
          note("plan", "Собираю файлы", "running");
          wire.push({ role: "assistant", content: parts.text.slice(0, 1500), ...assistantReason });
          wire.push({
            role: "user",
            content:
              finish === "length" || !parts.text.trim().endsWith("}")
                ? "Вызов не поместился. Раздели содержимое на несколько файлов меньшего размера и вызови save_files заново, одним JSON."
                : 'Исправь формат: только JSON {"tool":"save_files","arguments":{"folder":"Название","files":[{"path":"index.html","text":"полный html"}]}} или {"answer":"итог"}. Код в ответе не сохраняется.',
          });
          continue;
        }
      }
    }
    const filesMissing = Boolean(options.filesRequested) && !(options.hasFiles?.() ?? true);
    if (!calls.length) {
      const needWrite = Boolean(options.writeRequested) && !options.hasChanges();
      const asking = parts.text.trim().endsWith("?") && parts.text.trim().length < 600;
      const blocked = /достигнут предел|квот|подписк/i.test(lastToolError);
      if ((needWrite || filesMissing) && !asking && !blocked) {
        const saved = filesMissing ? await salvage(parts.text) : null;
        if (saved) return { text: saved, reason: "", usage };
        if (repaired < 3) {
          repaired += 1;
          if (!attempt.plainTools) options.forcePlain?.();
          note("plan", "Собираю файлы", "running");
          wire.push({ role: "assistant", content: parts.text.slice(0, 1500), ...assistantReason });
          wire.push({
            role: "user",
            content: filesMissing
              ? 'Папка без файлов не результат. Верни только JSON {"tool":"save_files","arguments":{"folder":"Название","files":[{"path":"index.html","text":"полный html"},{"path":"styles.css","text":"полный css"},{"path":"script.js","text":"полный js"}]}}. Не пиши код в answer.'
              : 'Результат ещё не сохранён. Верни только JSON {"tool":"save_files","arguments":{"folder":"Название","files":[{"path":"index.html","text":"полный текст"}]}} или {"answer":"один короткий вопрос?"}.',
          });
          continue;
        }
      }
      if (filesMissing && !asking) {
        const kept = parts.text.trim();
        const hint = options.hasChanges()
          ? "Папка есть, файлы не записались. Напишите «продолжай» — сохраню сайт целиком."
          : "Файлы на диск не легли. Напишите «продолжай» — соберу проект ещё раз.";
        parts.text =
          kept.length > 80 && !/не легли|не записались/i.test(kept)
            ? `${kept}\n\n${lastToolError ? `${lastToolError}\n\n` : ""}${hint}`
            : `${lastToolError ? `${lastToolError} ` : ""}${hint}`;
      } else if (needWrite && !asking)
        parts.text = `Изменения на дисках не выполнялись. ${lastToolError || "Модель не вызвала запись. Напишите «продолжай»."}`;
      else if (lastToolError && !asking) parts.text += `\n\nНе выполнено: ${lastToolError}`;
      if (parts.text.trim() || parts.reason.trim()) return { ...parts, usage, ...(replyHitLimit(parsed) ? { truncated: true } : {}) };
      break;
    }
    // Record actual execution, then keep exactly that history when the provider changes.
    wire.push({
      role: "assistant",
      content: parts.text.trim() ? parts.text : null,
      ...assistantReason,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.args },
      })),
    });
    const batch = calls.slice(0, 6);
    const runCall = async (call: Call) => {
      signal.throwIfAborted();
      const args = parseToolArguments(call.args);
      const info = stepInfo(call.name, args);
      options.onProgress?.({
        id: call.id,
        tool: call.name,
        label: info.label,
        detail: info.detail,
        status: "running",
      });
      const cut = !call.args.trim().endsWith("}") || finish === "length";
      const text = args
        ? await options.invoke(call.name, args)
        : JSON.stringify({
            error: cut
              ? "Вызов не поместился. Раздели содержимое на несколько файлов меньшего размера и вызови save_files заново."
              : "Некорректный JSON arguments. Передай объект аргументов, не массив.",
          });
      let failed = false;
      try {
        const result = JSON.parse(text);
        if (
          /^memory_(list|save|forget)$/.test(call.name) &&
          result &&
          typeof result === "object" &&
          !result.error &&
          result.ok !== false
        ) {
          lastMemoryResult = { name: call.name, data: result };
          memoryReceipts.push(lastMemoryResult);
        }
        if (typeof result.error === "string") {
          failed = true;
          lastToolError = result.error.slice(0, 300);
          if (/достигнут предел|сообщите пользователю|квот|подписк/i.test(result.error))
            releaseAnswer = true;
        } else if (
          result.saved ||
          result.created ||
          (Array.isArray(result.files) &&
            result.files.some((item: { saved?: boolean }) => item?.saved))
        )
          lastToolError = "";
      } catch {
        /* External tool replies may be non-JSON. */
      }
      options.onProgress?.({
        id: call.id,
        tool: call.name,
        label: info.label,
        detail: info.detail,
        status: failed ? "error" : "done",
      });
      return text;
    };
    const writes = (name: string) =>
      /^(save_my_text|save_files|create_my_folder|write_my_file|generate_image)$/.test(name);
    const texts: string[] = [];
    for (let index = 0; index < batch.length;) {
      if (writes(batch[index].name) || /^memory_(save|forget)$/.test(batch[index].name)) {
        texts.push(await runCall(batch[index]));
        index += 1;
        continue;
      }
      const group: Call[] = [];
      while (
        index < batch.length &&
        !writes(batch[index].name) &&
        !/^memory_(save|forget)$/.test(batch[index].name)
      ) {
        group.push(batch[index]);
        index += 1;
      }
      texts.push(...(await Promise.all(group.map((call) => runCall(call)))));
    }
    for (let index = 0; index < batch.length; index += 1)
      wire.push({ role: "tool", tool_call_id: batch[index].id, content: texts[index] });
    for (const skipped of calls.slice(batch.length))
      wire.push({
        role: "tool",
        tool_call_id: skipped.id,
        content: JSON.stringify({
          error:
            "Лимит 6 вызовов за один шаг. Этот вызов не выполнен; повторите его в следующем шаге.",
        }),
      });
    options.afterTools?.();
  }
  const recoveredMemory = memoryAnswer();
  if (
    recoveredMemory &&
    !options.hasChanges() &&
    !options.filesRequested &&
    !options.writeRequested
  )
    return recoveredMemory;
  if (options.hasChanges())
    return {
      text:
        options.filesRequested && !(options.hasFiles?.() ?? false)
          ? `Папка есть, файлы не записались. ${lastToolError || "Напишите «продолжай» — сохраню сайт целиком."}`
          : "Готово. Сохранённое уже на диске. Напишите «продолжай», если нужно доделать остальное.",
      reason: "",
      usage,
    };
  if (options.filesRequested && !(options.hasFiles?.() ?? false))
    return {
      text: `Файлы на диск не легли. ${lastToolError || "Напишите «продолжай» — соберу проект ещё раз."}`,
      reason: "",
      usage,
    };
  if (options.writeRequested)
    return {
      text: "Изменения на дисках не выполнялись: модель не завершила задачу за отведённые шаги. Попробуйте разбить её на части.",
      reason: "",
      usage,
    };
  return null;
}

function stepInfo(
  name: string,
  args: Record<string, unknown> | null,
): { label: string; detail?: string } {
  const text = (value: unknown, max = 80) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  if (name === "web_search") {
    const query = text(args?.query);
    return { label: query ? `Ищу «${query}»` : "Ищу в интернете" };
  }
  if (name === "fetch_url") {
    let host = "";
    try {
      host = new URL(text(args?.url, 500)).hostname;
    } catch {
      host = "";
    }
    return { label: host ? `Читаю ${host}` : "Читаю страницу" };
  }
  if (name === "send_web_image") return { label: "Ищу и прикрепляю картинку", detail: text(args?.query) || undefined };
  if (name === "generate_image") return { label: "Рисую", detail: text(args?.prompt) || undefined };
  if (name === "create_my_folder") {
    const folder = text(args?.name, 60);
    return { label: folder ? `Создаю папку «${folder}»` : "Создаю папку" };
  }
  if (name === "save_files") {
    const folder = text(args?.folder, 60);
    const names = Array.isArray(args?.files)
      ? args.files
          .flatMap((item) => {
            if (!item || typeof item !== "object") return [];
            const path = text(
              (item as { path?: unknown; name?: unknown }).path ||
                (item as { name?: unknown }).name,
              40,
            );
            return path ? [path.split("/").pop() || path] : [];
          })
          .slice(0, 4)
      : [];
    return {
      label: folder ? `Сохраняю проект «${folder}»` : "Сохраняю файлы",
      detail: names.length ? names.join(", ") : undefined,
    };
  }
  if (name === "save_my_text" || name === "write_my_file") {
    const file = text(args?.name, 60);
    return { label: file ? `Сохраняю ${file}` : "Сохраняю файл" };
  }
  if (name === "read_my_file" || name === "my_files") {
    const query = text(args?.query || args?.name, 60);
    return { label: query ? `Читаю «${query}»` : "Читаю файлы" };
  }
  if (name === "my_folders") return { label: "Смотрю папки" };
  if (name === "memory_list") return { label: "Смотрю память" };
  if (name === "memory_save") return { label: "Запоминаю", detail: text(args?.text) || undefined };
  if (name === "memory_forget") return { label: "Забываю", detail: text(args?.text) || undefined };
  if (/^m\d+_/.test(name)) {
    const label = name.replace(/^m\d+_/, "").replace(/_/g, " ");
    return {
      label: label ? `MCP: ${label}` : "MCP",
      detail: text(args?.query || args?.q || args?.text || args?.input) || undefined,
    };
  }
  return { label: name };
}

/** Pull a deliverable site out of a prose answer when a weak model did not call a tool. */
export function filesFromAnswer(text: string): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = [];
  const used = new Set<string>();
  const take = (path: string, body: string) => {
    const clean = body.replace(/\s+$/, "");
    if (clean.length < 40 || used.has(path) || files.length >= 8) return;
    used.add(path);
    files.push({ path, text: clean.slice(0, 80_000) });
  };
  for (const match of text.matchAll(/```([^\n`]*)\n([\s\S]*?)```/g)) {
    const info = (match[1] || "").trim();
    const body = match[2] || "";
    if (/^\s*\{/.test(body) && /"tool"\s*:/.test(body)) continue;
    const named = /([\w.-]+\.(?:html|htm|css|scss|js|mjs|jsx|svg|md))$/i.exec(info);
    if (named?.[1]) {
      take(named[1], body);
      continue;
    }
    const lang = info.split(/\s+/)[0]?.toLowerCase() || "";
    if (lang === "html" || /<!doctype|<html[\s>]/i.test(body))
      take(used.has("index.html") ? `page${files.length}.html` : "index.html", body);
    else if (lang === "css")
      take(used.has("styles.css") ? `styles${files.length}.css` : "styles.css", body);
    else if (lang === "javascript" || lang === "js")
      take(used.has("script.js") ? `script${files.length}.js` : "script.js", body);
    else if (lang === "markdown" || lang === "md") take("README.md", body);
    else if (lang === "svg") take("image.svg", body);
  }
  if (!files.length) {
    const doc = /<!doctype html[\s\S]{80,}/i.exec(text) || /<html[\s\S]{80,}/i.exec(text);
    if (doc) take("index.html", doc[0]);
  }
  const page = files.find(
    (file) => /\.html?$/i.test(file.path) && /<!doctype|<html[\s>]/i.test(file.text),
  );
  if (!page || looksLikeConfig(page.text)) return [];
  return files.filter((file) => !looksLikeConfig(file.text));
}

function looksLikeConfig(body: string): boolean {
  return /"inbounds"\s*:|"outbounds"\s*:|"listen_port"\s*:|sing-box|hysteria2/i.test(body);
}

function folderTitle(files: { path: string; text: string }[]): string {
  const html = files.find((file) => /\.html?$/i.test(file.path));
  const title = html ? /<title>([^<]{1,40})<\/title>/i.exec(html.text)?.[1]?.trim() : "";
  const clean = (title || "Сайт")
    .replace(/[^\p{L}\p{N} _.-]/gu, "")
    .trim()
    .slice(0, 40);
  return clean || "Сайт";
}

function finishReason(payload: Record<string, unknown>): string {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = choices[0];
  const reason =
    first && typeof first === "object" ? (first as { finish_reason?: unknown }).finish_reason : "";
  return typeof reason === "string" ? reason : "";
}
