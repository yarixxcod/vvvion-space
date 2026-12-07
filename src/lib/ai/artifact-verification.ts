import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { parse as parseCss } from "postcss";

type ArtifactFile = { name: string; text: string };
type Warning = { code: string; file?: string; line?: number; target?: string };
type Check = "json-syntax" | "html-parse" | "css-parse" | "local-batch-links";

const MAX_WARNINGS = 12;
const MAX_BYTES = 400_000;
const MAX_FILE_BYTES = 100_000;
const MAX_FILES = 12;
const MAX_REFS = 192;
const MAX_CSS_BLOCKS = 48;
const ORIGIN = "https://artifact.invalid";
const SOURCE_TAGS = new Set(["audio", "embed", "iframe", "img", "input", "script", "source", "track", "video"]);
const LINK_TAGS = new Set(["a", "area", "link", "image", "use"]);

function localTarget(ref: string, filename: string) {
  const value = ref.trim();
  if (!value || value.length > 240 || /^(?:[#?]|[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(value))
    return null;
  try {
    const url = new URL(value, `${ORIGIN}/${encodeURIComponent(filename)}`);
    if (url.origin !== ORIGIN) return null;
    const path = decodeURIComponent(url.pathname).slice(1);
    // Do not include URL query/fragment values or control bytes in verification output.
    // eslint-disable-next-line no-control-regex
    return /[\u0000-\u001f\u007f]/.test(path) ? null : path;
  } catch {
    return null;
  }
}

/** Verify only the actual output files in this write; never fetch URLs or execute generated code. */
export function verifySavedArtifacts(files: readonly ArtifactFile[], incomplete = false) {
  const warnings: Warning[] = [];
  const groups = new Set<Check>();
  const warningKeys = new Set<string>();
  let omitted = 0;
  let remaining = MAX_BYTES;
  let references = 0;
  let cssBlocks = 0;
  let refsCapped = false;
  let cssCapped = false;
  function warn(warning: Warning) {
    const key = JSON.stringify(warning);
    if (warningKeys.has(key)) return;
    if (warnings.length < MAX_WARNINGS) {
      warnings.push(warning);
      warningKeys.add(key);
    } else omitted += 1;
  }
  if (incomplete) warn({ code: "batch-incomplete" });
  if (files.length > MAX_FILES) warn({ code: "verification-file-limit" });
  const batch = files.slice(0, MAX_FILES);
  const names = new Set(batch.map(file => file.name));
  function checkLink(ref: string, file: string) {
    if (references >= MAX_REFS) {
      if (!refsCapped) warn({ code: "verification-link-limit" });
      refsCapped = true;
      return;
    }
    references++;
    const target = localTarget(ref, file);
    if (target === null) return;
    groups.add("local-batch-links");
    if (!names.has(target))
      warn({ code: "local-target-not-in-batch", file, target });
  }
  function checkCss(text: string, file: string, inline = false, links = true) {
    if (cssBlocks >= MAX_CSS_BLOCKS) {
      if (!cssCapped) warn({ code: "verification-css-limit" });
      cssCapped = true;
      return;
    }
    cssBlocks++;
    groups.add("css-parse");
    try {
      const root = parseCss(inline ? `v{${text}}` : text);
      if (!links) return;
      const scan = (value: string) => {
        // Match literal URLs only. CSS escapes and dynamic expressions are not resolved.
        const literals = /(?<![\w-])url\(\s*(?:"([^"\\]{1,240})"|'([^'\\]{1,240})'|([^()"\s'\\]{1,240}))\s*\)|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\/\*[\s\S]*?\*\//gi;
        for (const match of value.matchAll(literals)) {
          const ref = match[1] ?? match[2] ?? match[3];
          if (ref) checkLink(ref, file);
          if (refsCapped) return;
        }
      };
      root.walkAtRules(/^import$/i, rule => {
        const quoted = /^(?:"([^"\\]{1,240})"|'([^'\\]{1,240})')/.exec(rule.params);
        if (quoted) checkLink(quoted[1] ?? quoted[2], file);
        else scan(rule.params);
        return refsCapped ? false : undefined;
      });
      if (!refsCapped) root.walkDecls(decl => {
        scan(decl.value);
        return refsCapped ? false : undefined;
      });
    } catch (error) {
      if (error instanceof Error && error.name === "CssSyntaxError") {
        const line = (error as { line?: number }).line;
        warn({ code: "css-parse-error", file, ...(line ? { line } : {}) });
      } else warn({ code: "css-check-incomplete", file });
    }
  }
  for (const { name: file, text } of batch) {
    if (!/\.(?:json|html?|css)$/i.test(file)) continue;
    const size = Buffer.byteLength(text);
    if (size > MAX_FILE_BYTES || (remaining -= size) < 0) {
      warn({ code: "verification-byte-limit", file });
      continue;
    }
    if (/\.json$/i.test(file)) {
      groups.add("json-syntax");
      try { JSON.parse(text); } catch { warn({ code: "invalid-json", file }); }
    } else if (/\.css$/i.test(file)) {
      checkCss(text, file);
    } else {
      groups.add("html-parse");
      try {
        const document = parse(text, {
          onParseError: ({ code, startLine }) => {
            // HTML fragments can be valid artifacts; don't require a document declaration.
            if (code !== "missing-doctype") warn({ code: `html-${code}`, file, line: startLine });
          },
        });
        const stack: Html.Node[] = [document];
        const elements: Html.Element[] = [];
        let hasBase = false;
        while (stack.length) {
          const node = stack.pop()!;
          if ("tagName" in node) {
            elements.push(node);
            hasBase ||= node.tagName === "base" && node.attrs.some(attr => attr.name === "href");
          }
          if ("childNodes" in node) for (const child of node.childNodes) stack.push(child);
        }
        if (hasBase) warn({ code: "html-base-not-resolved", file });
        for (const element of elements) {
          const tag = element.tagName;
          for (const attr of element.attrs) {
            if (attr.name === "style") checkCss(attr.value, file, true, !hasBase);
            if (!hasBase && (
              (attr.name === "href" && LINK_TAGS.has(tag)) ||
              (attr.name === "src" && SOURCE_TAGS.has(tag)) ||
              (attr.name === "poster" && tag === "video")
            )) checkLink(attr.value, file);
          }
          if (tag === "style") {
            const css = element.childNodes.map(node => "value" in node ? node.value : "").join("");
            checkCss(css, file, false, !hasBase);
          }
        }
      } catch {
        warn({ code: "html-check-incomplete", file });
      }
    }
  }
  const status = warnings.length ? "warnings" : groups.size ? "passed" : "not_checked";
  return { status, scope: "static-saved-batch", checked: [...groups], warnings, omitted } as const;
}
