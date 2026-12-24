"""Adds compression and HSTS to the site blocks of a Caddyfile: caddy-speed.py <current> <result>.

Only a managed block is ever rewritten. What an operator set by hand stays and is not duplicated.
"""
import re
import sys
from pathlib import Path

HOSTS = ("vvvion.space", "rus.vvvion.space")
BEGIN, END = "# BEGIN VVVION SPEED", "# END VVVION SPEED"
OLD_BEGIN, OLD_END = "# BEGIN VVVION MAIN HSTS", "# END VVVION MAIN HSTS"
# Streams are left alone: replies of the models come through /api and /v1 and must not be held back.
TYPES = ("text/html*", "text/css*", "text/javascript*", "application/javascript*", "application/json*",
         "application/manifest+json*", "application/wasm*", "application/xml*", "text/xml*", "image/svg+xml*")
ENCODE = ("\t@vvvion_zip not path /api/* /v1/*\n"
          "\tencode @vvvion_zip {\n\t\tzstd\n\t\tgzip\n\t\tminimum_length 1024\n\t\tmatch {\n"
          + "".join(f"\t\t\theader Content-Type {kind}\n" for kind in TYPES) + "\t\t}\n\t}\n")
# A month, renewed by every visit. Long enough to protect, short enough to leave a way back.
HSTS = '\theader Strict-Transport-Security "max-age=2592000"\n'


def stage(text):
    for begin, end in ((BEGIN, END), (OLD_BEGIN, OLD_END)):
        if text.count(begin) != text.count(end):
            raise SystemExit("Некорректные границы управляемого блока.")
        text = re.sub(r"(?ms)^[ \t]*" + re.escape(begin) + r"\n.*?^[ \t]*" + re.escape(end) + r"\n?", "", text)
    done = []
    for host in HOSTS:
        name = re.compile(r"(?:https://)?" + re.escape(host) + r"(?::443)?")
        found = [m for m in re.finditer(r"(?m)^([^\s#({][^{}\n]*?)[ \t]*\{[ \t]*\n", text)
                 if any(name.fullmatch(part) for part in re.split(r"[,\s]+", m[1]))]
        if not found and host != HOSTS[0]:
            continue
        if len(found) != 1:
            raise SystemExit(f"Не нашёл отдельный блок {host}; Caddyfile не изменён.")
        start = found[0].end()
        close = re.search(r"(?m)^\}", text[start:])
        if not close:
            raise SystemExit(f"Не нашёл конец блока {host}.")
        body = "\n".join(line for line in text[start:start + close.start()].splitlines() if not line.lstrip().startswith("#"))
        if BEGIN in text[start:start + close.start()]:
            continue
        add = "" if re.search(r"(?m)^\s*encode\b", body) else ENCODE
        if "strict-transport-security" not in body.lower():
            add += HSTS
        if add:
            text = f"{text[:start]}\t{BEGIN}\n{add}\t{END}\n{text[start:]}"
        done.append(host)
    return text, done


if __name__ == "__main__":
    result, hosts = stage(Path(sys.argv[1]).read_text())
    Path(sys.argv[2]).write_text(result)
    print("Блоки:", ", ".join(hosts))
