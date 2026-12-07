import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { isNetworkError, loadError as friendlyError } from "@/lib/load-error";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { UploadMeter, sizeLabel, type UploadView } from "@/components/yaronetic/upload-meter";
import { getBearerToken } from "@/lib/auth/client";
import { useLang, useTx } from "@/lib/lang";
import { adminDate } from "@/lib/admin-date";

import { ReleaseRequestError, retryReleaseRequest, sendReleaseParts } from "@/lib/social/release-upload";
import { RELEASE_MAX_MIB, releaseSizeOk } from "@/lib/social/release-rules";

type Platform = "android" | "windows";

type ReleaseView = {
  source: "live" | "builtin" | "none";
  versionCode: number;
  versionName: string;
  fileName: string;
  changelog: string;
  force: boolean;
  size: number;
};

type AndroidStatus = { current: ReleaseView | null; nextCode: number };
type WindowsCurrent = { version: string; fileName: string; changelog: string; size: number; publishedAt: string | null; url: string };
type WindowsStatus = { platform: "windows"; current: WindowsCurrent | null };

type Reply = AndroidStatus & WindowsStatus & { received?: number; message?: string; uploadId?: string; chunkBytes?: number; ready?: boolean; fallback?: boolean };

function parseReply(status: number, raw: string): Reply {
  let reply: Partial<Reply> = {};
  try {
    reply = JSON.parse(raw) ?? {};
  } catch {
    if (status >= 200 && status < 300) throw new ReleaseRequestError("Сервер не подтвердил отправку");
  }
  if (status < 200 || status >= 300) {
    const fallback = status === 401 || status === 403 ? "Сессия истекла или нет доступа к обновлениям"
      : status === 413 ? "Сервер отклонил размер части установщика"
      : status >= 500 ? "Сервер обновлений временно недоступен" : "Запрос отклонён";
    throw new ReleaseRequestError(reply.message || fallback, status);
  }
  return reply as Reply;
}

async function call(platform: Platform, body?: Record<string, unknown>, timeout = 20_000, signal?: AbortSignal) {
  const headers = new Headers();
  if (body) headers.set("content-type", "application/json");
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const query = platform === "windows" && !body ? "?platform=windows" : "";
  const payload = body ? { ...body, ...(platform === "windows" ? { platform: "windows" } : {}) } : undefined;
  const res = await fetch(`/api/app-release${query}`, {
    method: payload ? "POST" : "GET",
    credentials: "same-origin",
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
  });
  return parseReply(res.status, await res.text());
}

function sendPart(platform: Platform, id: string, index: number, part: Blob, report: (size: number) => void): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const query = new URLSearchParams({ platform, index: String(index) });
    xhr.open("POST", `/api/app-release?${query}`);
    xhr.timeout = 70_000;
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Release-Id", id);
    const token = getBearerToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (event) => report(event.loaded);
    xhr.onerror = () => reject(new ReleaseRequestError("Связь прервалась при отправке части"));
    xhr.ontimeout = () => reject(new ReleaseRequestError("Сервер не успел подтвердить часть", 408));
    xhr.onload = () => {
      try {
        resolve(parseReply(xhr.status, xhr.responseText));
      } catch (error) {
        reject(error);
      }
    };
    xhr.send(part);
  });
}

export function AppReleaseCard() {
  const tx = useTx();
  const lang = useLang();
  const [platform, setPlatform] = useState<Platform>("android");
  const [android, setAndroid] = useState<AndroidStatus | null>(null);
  const [windows, setWindows] = useState<WindowsStatus | null>(null);
  const [versionName, setVersionName] = useState("");
  const [versionCode, setVersionCode] = useState("");
  const [notes, setNotes] = useState("");
  const [force, setForce] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [meter, setMeter] = useState<UploadView | null>(null);
  const [phase, setPhase] = useState<"prepare" | "upload" | "save" | "finish" | null>(null);
  const [backup, setBackup] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const session = useRef<{ file: File; meta: string; id: string } | null>(null);
  const action = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void call(platform, undefined, 20_000, controller.signal)
      .then((row) => {
        setLoadError("");
        if (platform === "windows") setWindows(row as WindowsStatus);
        else {
          const next = row as AndroidStatus;
          setAndroid(next);
          setVersionCode(String(next.nextCode));
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : "Обновление не открылось");
      });
    return () => controller.abort();
  }, [platform, reload]);

  async function sendFile(selected: File, data: Record<string, unknown>, id: string) {
    setPhase("prepare");
    setBackup(false);
    setMeter({ name: selected.name, ratio: 0, loaded: 0, total: selected.size, speed: 0 });
    const start = await retryReleaseRequest(() => call(platform, { ...data, op: "begin", uploadId: id }));
    if (start.uploadId !== id) throw new Error("Сервер не подтвердил номер загрузки");
    setPhase("upload");
    const started = performance.now();
    const base = start.received || 0;
    setBackup(start.fallback === true);
    await sendReleaseParts(
      selected, start,
      async (index, part) => {
        setPhase("upload");
        const reply = await sendPart(platform, id, index, part, (sent) => {
          if (sent >= part.size) setPhase("save");
        });
        if (reply.fallback) setBackup(true);
        return reply;
      },
      async () => {
        const reply = await call(platform, { op: "status", uploadId: id });
        if (reply.fallback) setBackup(true);
        return reply;
      },
      (loaded) => {
        const seconds = Math.max(0.25, (performance.now() - started) / 1000);
        setMeter({ name: selected.name, ratio: loaded / selected.size, loaded, total: selected.size, speed: Math.max(0, loaded - base) / seconds });
      },
    );
  }

  async function publish() {
    if (action.current) return;
    if (!file) {
      toast(tx({ ru: "Сначала выберите файл", en: "Choose the file first", kk: "Алдымен файлды таңдаңыз" }));
      return;
    }
    if (platform === "android" && !file.name.toLowerCase().endsWith(".apk")) {
      toast.error(tx({ ru: "Нужен файл установщика", en: "An installer file is required", kk: "Орнатқыш файл керек" }));
      return;
    }
    if (platform === "windows" && !file.name.toLowerCase().endsWith(".exe")) {
      toast.error(tx({ ru: "Нужен файл .exe", en: "An .exe file is required", kk: ".exe файлы керек" }));
      return;
    }
    if (platform === "windows" && !signature.trim()) {
      toast.error(tx({ ru: "Нужен файл подписи .sig", en: "The .sig file is required", kk: ".sig файлы керек" }));
      return;
    }
    if (platform === "android") {
      const code = Number(versionCode);
      if (!/^[0-9]+(\.[0-9]+){1,3}$/.test(versionName.trim())) {
        toast.error(tx({ ru: "Введите версию в формате 2.4.0", en: "Enter a version such as 2.4.0", kk: "Нұсқаны 2.4.0 пішімінде енгізіңіз" }));
        return;
      }
      if (!Number.isInteger(code) || code < (android?.nextCode ?? 1) || code > 1_000_000) {
        toast.error(tx({ ru: "Укажите допустимый номер выше текущего", en: "Enter a valid version code above the current one", kk: "Ағымдағыдан жоғары жарамды нұсқа кодын енгізіңіз" }));
        return;
      }
    }
    if (!releaseSizeOk(platform, file.size)) {
      toast.error(platform === "windows"
        ? tx({ ru: `Размер установщика должен быть от 1 до ${RELEASE_MAX_MIB} МБ`, en: `The installer must be between 1 and ${RELEASE_MAX_MIB} MB`, kk: `Орнатқыш өлшемі 1–${RELEASE_MAX_MIB} МБ болуы керек` })
        : tx({ ru: `Размер APK должен быть от 1 КБ до ${RELEASE_MAX_MIB} МБ`, en: `The APK must be between 1 KB and ${RELEASE_MAX_MIB} MB`, kk: `APK өлшемі 1 КБ–${RELEASE_MAX_MIB} МБ болуы керек` }));
      return;
    }
    const data = {
      platform, versionCode: Number(versionCode), versionName: versionName.trim(),
      changelog: notes, force, size: file.size, signature,
    };
    const meta = JSON.stringify(data);
    if (session.current?.file !== file || session.current.meta !== meta) {
      session.current = { file, meta, id: crypto.randomUUID() };
    }
    const id = session.current.id;
    action.current = true;
    setBusy(true);
    try {
      await sendFile(file, data, id);
      setPhase("finish");
      const next = await retryReleaseRequest(() => call(platform, { op: "finish", uploadId: id }, 130_000), 2);
      session.current = null;
      if (platform === "windows") setWindows(next as WindowsStatus);
      else {
        setAndroid(next as AndroidStatus);
        setVersionCode(String((next as AndroidStatus).nextCode));
      }
      setVersionName("");
      setNotes("");
      setForce(false);
      setFile(null);
      setSignature("");
      toast(tx({ ru: "Обновление опубликовано", en: "Update published", kk: "Жаңарту жарияланды" }));
    } catch (error) {
      if (error instanceof ReleaseRequestError && error.status === 409) session.current = null;
      toast.error(error instanceof Error ? error.message : "Файл не опубликован");
    } finally {
      action.current = false;
      setPhase(null);
      setMeter(null);
      setBusy(false);
    }
  }

  async function remove() {
    if (action.current) return;
    const question = platform === "windows"
      ? tx({ ru: "Снять Windows-версию? Приложение перестанет её предлагать.", en: "Remove the Windows release? The app will stop offering it.", kk: "Windows нұсқасын алу керек пе?" })
      : tx({ ru: "Снять это обновление Android?", en: "Remove this Android update?", kk: "Осы Android жаңартуын алып тастау керек пе?" });
    if (!window.confirm(question)) return;
    action.current = true;
    setBusy(true);
    try {
      const next = await call(platform, { op: "drop" });
      if (platform === "windows") setWindows(next as WindowsStatus);
      else {
        setAndroid(next as AndroidStatus);
        setVersionCode(String((next as AndroidStatus).nextCode));
      }
      session.current = null;
      toast(tx({ ru: "Обновление убрано", en: "Update removed", kk: "Жаңарту алынды" }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось убрать");
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  const waiting = (platform === "android" && !android) || (platform === "windows" && !windows);
  const stageLabel = phase === "prepare" ? tx({ ru: "Подготавливаем отправку…", en: "Preparing upload…", kk: "Жүктеуді дайындап жатырмыз…" })
    : phase === "finish" ? tx({ ru: "Проверяем файл и публикуем…", en: "Checking and publishing…", kk: "Файлды тексеріп, жариялап жатырмыз…" })
    : phase === "save" ? tx({ ru: "Сохраняем часть файла…", en: "Saving this part…", kk: "Файл бөлігін сақтап жатырмыз…" }) : null;
  const retryLoad = () => { setLoadError(""); setReload((value) => value + 1); };
  const progress = meter ? (
    <div className="mt-3">
      <UploadMeter view={meter} />
      {stageLabel ? <p role="status" className="mt-1 text-xs text-muted">{stageLabel}</p> : null}
      {backup ? <p className="mt-1 text-xs text-muted">{tx({ ru: "Запись через резервное хранилище", en: "Saving to backup storage", kk: "Резервтік қоймаға сақталып жатыр" })}</p> : null}
    </div>
  ) : null;
  const current = android?.current;

  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-subtle p-1">
        {(["android", "windows"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={platform === item}
            disabled={busy}
            className={`press h-11 rounded-xl text-sm font-medium ${platform === item ? "bg-elev text-fg shadow-sm" : "text-muted"}`}
            onClick={() => {
              if (item === platform) return;
              setLoadError("");
              setPlatform(item);
              setFile(null);
              setSignature("");
              setMeter(null);
            }}
          >
            {item === "android" ? "Android" : "Windows"}
          </button>
        ))}
      </div>
      {waiting ? (loadError ? (isNetworkError(loadError) ? <SectionUnavailable retry={retryLoad} /> : (
        <div className="mt-3 space-y-2 text-sm">
          <p role="status">{friendlyError(loadError)}</p>
          <button type="button" className="press h-10 rounded-xl border border-line px-3" onClick={retryLoad}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button>
        </div>
      )) : <PageLoader />) : platform === "android" ? (
        <>
          <p className="mt-3 text-sm text-muted">{tx({ ru: "Android проверяет обновление при запуске и при возврате в приложение, не чаще раза в шесть часов.", en: "Android checks for updates at launch and when the app returns to the foreground, at most once every six hours.", kk: "Android жаңартуды қолданба ашылғанда және оған оралғанда, алты сағатта бір реттен жиі емес тексереді." })}</p>
          {current ? (
            <section className="mt-3 rounded-[1.4rem] border border-line bg-elev p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="font-serif text-2xl tracking-tight">
                  {current.versionName}
                  <span className="ml-2 text-sm text-faint">{tx({ ru: "№", en: "Code", kk: "Код" })} {current.versionCode}</span>
                </h4>
                <p className="text-xs text-faint">{sizeLabel(current.size, lang)}</p>
              </div>
              <p className="mt-1 truncate text-xs text-faint">{current.fileName}</p>
              {current.force ? <p className="mt-2 text-xs text-muted">{tx({ ru: "Без кнопки «Позже»", en: "Require this update", kk: "Осы жаңарту міндетті" })}</p> : null}
              {current.changelog ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{current.changelog}</p> : <p className="mt-3 text-sm text-faint">{tx({ ru: "Текст обновления пуст.", en: "No release notes.", kk: "Жаңарту жазбалары жоқ." })}</p>}
              <button type="button" disabled={busy} className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm text-danger disabled:opacity-40" onClick={() => void remove()}>
                {tx({ ru: "Удалить", en: "Remove", kk: "Алып тастау" })}
              </button>
            </section>
          ) : (
            <p className="mt-3 text-sm text-muted">{tx({ ru: "Сейчас обновления нет. Загрузите установщик.", en: "No Android update yet.", kk: "Android жаңартуы әзірге жоқ." })}</p>
          )}
          <fieldset disabled={busy} className="mt-3 rounded-[1.4rem] border border-line bg-bg p-4">
            <h4 className="text-sm font-medium">{tx({ ru: "Новое обновление", en: "New Android update", kk: "Жаңа Android жаңартуы" })}</h4>
            <label className="mt-3 block text-xs text-faint">
              {tx({ ru: "Версия", en: "Version", kk: "Нұсқа" })}
              <input className="field mt-1" value={versionName} placeholder="2.4.0" maxLength={20} onChange={(event) => setVersionName(event.target.value)} />
            </label>
            <label className="mt-3 block text-xs text-faint">
              {tx({ ru: "Номер, больше текущего", en: "Version code above the current one", kk: "Ағымдағыдан жоғары нұсқа коды" })}
              <input className="field mt-1" inputMode="numeric" value={versionCode} maxLength={7} onChange={(event) => setVersionCode(event.target.value.replace(/\D/g, "").slice(0, 7))} />
            </label>
            <label className="mt-3 block text-xs text-faint">
              {tx({ ru: "Что изменилось", en: "Release notes", kk: "Жаңарту жазбалары" })}
              <textarea className="field mt-1 min-h-28 resize-y py-2" value={notes} maxLength={2000} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} />
              {tx({ ru: "Без кнопки «Позже»", en: "Require this update", kk: "Осы жаңарту міндетті" })}
            </label>
            <label className="press mt-3 flex h-11 cursor-pointer items-center justify-center rounded-xl border border-line px-3 text-sm">
              {file ? file.name : tx({ ru: "Выбрать APK", en: "Choose the APK", kk: "APK таңдау" })}
              <input type="file" accept=".apk,application/vnd.android.package-archive" className="hidden" onChange={(event) => { const next = event.target.files?.[0] ?? null; event.target.value = ""; setFile(next); }} />
            </label>
            <ReleaseSizeHint />
            {progress}
            <button type="button" disabled={busy} className="press mt-3 h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void publish()}>
              {tx({ ru: "Опубликовать", en: "Publish", kk: "Жариялау" })}
            </button>
          </fieldset>
        </>
      ) : (
        <WindowsForm
          info={windows}
          busy={busy}
          versionName={versionName}
          notes={notes}
          file={file}
          signature={signature}
          progress={progress}
          onVersion={setVersionName}
          onNotes={setNotes}
          onFile={setFile}
          onSignature={setSignature}
          onPublish={() => void publish()}
          onRemove={() => void remove()}
        />
      )}
    </div>
  );
}

function WindowsForm(props: {
  info: WindowsStatus | null;
  busy: boolean;
  versionName: string;
  notes: string;
  file: File | null;
  signature: string;
  progress: React.ReactNode;
  onVersion: (value: string) => void;
  onNotes: (value: string) => void;
  onFile: (file: File | null) => void;
  onSignature: (value: string) => void;
  onPublish: () => void;
  onRemove: () => void;
}) {
  const tx = useTx();
  const lang = useLang();
  const current = props.info?.current;
  const when = current?.publishedAt ? adminDate(current.publishedAt, lang, true) : "";
  return (
    <>
      <p className="mt-3 text-sm text-muted">
        {tx({
          ru: "Приложение Windows проверяет обновление через 30 секунд после запуска и затем каждые 4 часа. Для публикации нужны установщик и его подпись.",
          en: "The Windows app checks for an update 30 seconds after launch and then every 4 hours. Publishing requires the installer and its signature.",
          kk: "Windows қолданбасы жаңартуды 30 секундтан кейін және әр 4 сағат сайын тексереді. Жариялау үшін орнатқыш пен қолтаңба қажет.",
        })}
      </p>
      {current ? (
        <section className="mt-3 rounded-[1.4rem] border border-line bg-elev p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="font-serif text-2xl tracking-tight">{current.version}</h4>
            <p className="text-xs text-faint">{sizeLabel(current.size, lang)}</p>
          </div>
          <p className="mt-1 truncate text-xs text-faint">{current.fileName}</p>
          {when ? <p className="mt-1 text-xs text-faint">{when}</p> : null}
          <a className="mt-2 inline-flex text-sm text-accent" href={current.url}>{tx({ ru: "Скачать установщик", en: "Download the installer", kk: "Орнатқышты жүктеу" })}</a>
          {current.changelog ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{current.changelog}</p> : null}
          <button type="button" disabled={props.busy} className="press mt-3 h-11 rounded-xl border border-line px-3 text-sm text-danger disabled:opacity-40" onClick={props.onRemove}>
            {tx({ ru: "Снять", en: "Remove", kk: "Алу" })}
          </button>
        </section>
      ) : (
        <p className="mt-3 text-sm text-muted">{tx({ ru: "Windows-версии пока нет.", en: "No Windows release yet.", kk: "Windows нұсқасы әлі жоқ." })}</p>
      )}
      <fieldset disabled={props.busy} className="mt-3 rounded-[1.4rem] border border-line bg-bg p-4">
        <h4 className="text-sm font-medium">{tx({ ru: "Новая версия Windows", en: "New Windows version", kk: "Жаңа Windows нұсқасы" })}</h4>
        <p className="mt-2 text-xs text-faint">
          {tx({
            ru: "Файлы берутся из артефакта сборки GitHub Actions vvvion-space-desktop-windows-x64: VVVion Space_X.Y.Z_x64-setup.exe и VVVion Space_X.Y.Z_x64-setup.exe.sig.",
            en: "Use the GitHub Actions artifact vvvion-space-desktop-windows-x64: the setup .exe and its .sig.",
            kk: "GitHub Actions артефактісіндегі .exe және .sig файлдарын жүктеңіз.",
          })}
        </p>
        <label className="mt-3 block text-xs text-faint">
          {tx({ ru: "Версия", en: "Version", kk: "Нұсқа" })}
          <input className="field mt-1" value={props.versionName} placeholder="0.2.0" maxLength={20} onChange={(event) => props.onVersion(event.target.value)} />
        </label>
        <label className="mt-3 block text-xs text-faint">
          {tx({ ru: "Что нового", en: "What’s new", kk: "Не жаңалық" })}
          <textarea className="field mt-1 min-h-28 resize-y py-2" value={props.notes} maxLength={2000} onChange={(event) => props.onNotes(event.target.value)} />
        </label>
        <label className="press mt-3 flex h-11 cursor-pointer items-center justify-center rounded-xl border border-line px-3 text-sm">
          {props.file ? props.file.name : tx({ ru: "Выбрать установщик .exe", en: "Choose the .exe installer", kk: ".exe орнатқышты таңдау" })}
          <input type="file" accept=".exe" className="hidden" onChange={(event) => { props.onFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
        </label>
        <label className="press mt-2 flex h-11 cursor-pointer items-center justify-center rounded-xl border border-line px-3 text-sm">
          {props.signature ? tx({ ru: "Подпись выбрана", en: "Signature selected", kk: "Қолтаңба таңдалды" }) : tx({ ru: "Выбрать подпись .sig", en: "Choose the .sig file", kk: ".sig қолтаңбаны таңдау" })}
          <input
            type="file"
            accept=".sig,text/plain"
            className="hidden"
            onChange={(event) => {
              const next = event.target.files?.[0];
              event.target.value = "";
              if (!next) return;
              void next.text().then((text) => props.onSignature(text)).catch(() => toast.error(tx({ ru: "Подпись не прочиталась", en: "Could not read the signature", kk: "Қолтаңба оқылмады" })));
            }}
          />
        </label>
        <ReleaseSizeHint />
        {props.progress}
        <button type="button" disabled={props.busy} className="press mt-3 h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40" onClick={props.onPublish}>
          {tx({ ru: "Опубликовать", en: "Publish", kk: "Жариялау" })}
        </button>
      </fieldset>
    </>
  );
}

function ReleaseSizeHint() {
  const tx = useTx();
  return <p className="mt-2 text-xs text-muted">{tx({
    ru: `До ${RELEASE_MAX_MIB} МБ на установщик.`,
    en: `Up to ${RELEASE_MAX_MIB} MB per installer.`,
    kk: `Әр орнатқыш ${RELEASE_MAX_MIB} МБ-қа дейін.`,
  })}</p>;
}
