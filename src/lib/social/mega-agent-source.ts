import { MEGA_BROWSER_ORIGINS } from "./mega-browser-origins.ts";

export const AGENT_VERSION = 2;

export const AGENT_SOURCE = String.raw`#!/usr/bin/env python3
import errno
import hashlib
import hmac
import json
import os
import re
import ssl
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, quote, urlsplit

VERSION = ${AGENT_VERSION}
ROOT = os.environ["MEGA_ROOT"]
TOKEN = os.environ["MEGA_TOKEN"]
PORT = int(os.environ["MEGA_PORT"])
CERT = os.environ["MEGA_CERT"]
KEY = os.environ["MEGA_KEY"]
FORBIDDEN = {443, 8443}
CHUNK = 1572864
GIB = 2 ** 30
MAX_FILE = 2 * GIB
FLOOR = int(os.environ.get("MEGA_FLOOR", "0"))
ORIGINS = frozenset(${JSON.stringify(MEGA_BROWSER_ORIGINS)})
PATH = re.compile(r"/blob/([0-9a-f]{32})/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")
STATE = os.path.join(ROOT, ".reservations")
LOCK = threading.RLock()
RESERVATIONS = {}
OURS = 0
PRK = hmac.digest(bytes(32), TOKEN.encode("ascii"), "sha256")
SIGNING_KEY = hmac.digest(PRK, b"vvvion-mega-direct/v1\x01", "sha256")
INLINE = frozenset(("image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4",
    "video/webm", "video/quicktime", "audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg",
    "audio/webm", "audio/flac", "application/pdf"))


def path_of(route):
    match = PATH.fullmatch(route)
    return os.path.join(ROOT, *match.groups()) if match else None


def size_of(path):
    try:
        return os.stat(path).st_size
    except FileNotFoundError:
        return 0


def disk_space():
    stat = os.statvfs(ROOT)
    total = stat.f_blocks * stat.f_frsize
    return total, stat.f_bavail * stat.f_frsize, FLOOR or max(5 * GIB, total // 10)


def save_reservations():
    with open(STATE + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(RESERVATIONS, handle, separators=(",", ":"))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(STATE + ".tmp", STATE)


def remove_blob(path):
    global OURS
    size = size_of(path)
    try:
        os.unlink(path)
    except FileNotFoundError:
        return
    OURS = max(0, OURS - size)


def expire():
    now = time.time()
    expired = [route for route, row in RESERVATIONS.items() if row[1] <= now]
    for route in expired:
        remove_blob(path_of(route))
        del RESERVATIONS[route]
    if expired:
        save_reservations()


def remaining_reservations():
    return sum(max(0, size - size_of(path_of(route))) for route, (size, _) in RESERVATIONS.items())


def signed_fields(method, target, headers):
    if not PATH.fullmatch(target.path) or method not in ("GET", "HEAD", "PUT"):
        return None
    try:
        pairs = parse_qsl(target.query, keep_blank_values=True, strict_parsing=True,
                          encoding="utf-8", errors="strict", max_num_fields=8)
        fields = dict(pairs)
        expected = {"exp", "sig", "name", "d", "mime"}
        if method == "PUT":
            expected |= {"off", "len"}
        if len(fields) != len(pairs) or fields.keys() != expected:
            return None
        exp = int(fields["exp"])
        now = int(time.time())
        if exp < now - 60 or exp > now + 360 or len(fields["name"]) > 80:
            return None
        if fields["d"] not in ("inline", "attachment"):
            return None
        parts = [method, target.path, fields["exp"], fields["name"], fields["d"], fields["mime"]]
        if method == "PUT":
            parts += [fields["off"], fields["len"]]
            if headers is not None and (headers.get("X-Offset") != fields["off"] or
                                        headers.get("Content-Length") != fields["len"]):
                return None
        payload = json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        signature = hmac.new(SIGNING_KEY, payload, hashlib.sha256).hexdigest()
        if re.fullmatch(r"[a-f0-9]{64}", fields["sig"]) and hmac.compare_digest(signature, fields["sig"]):
            return fields
    except (ValueError, UnicodeError):
        pass
    return None


def byte_range(value, size):
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", value or "")
    if not match or size == 0:
        raise ValueError
    start, end = match.groups()
    if not start:
        if not end or int(end) == 0:
            raise ValueError
        return max(0, size - int(end)), size - 1
    start = int(start)
    end = min(size - 1, int(end)) if end else size - 1
    if start > end:
        raise ValueError
    return start, end


class Handler(BaseHTTPRequestHandler):
    # Close rejected requests and avoid keeping an idle slot per browser.
    protocol_version = "HTTP/1.0"
    direct = None

    def log_message(self, fmt, *args):
        pass

    def _target(self):
        return urlsplit(self.path)

    def _route(self):
        return self._target().path

    def end_headers(self):
        if self.direct is not None:
            self.send_header("Vary", "Origin")
            origin = self.headers.get("Origin")
            if origin in ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range, Content-Disposition, X-Size")
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        super().end_headers()

    def _authorized(self, allow_signed=False):
        target = self._target()
        if target.query:
            if allow_signed:
                self.direct = signed_fields(self.command, target, self.headers)
                if self.direct is not None:
                    if self.command != "PUT" or self.headers.get("Origin") in ORIGINS:
                        return True
                    self.direct = None
            self.send_error(403)
            return False
        value = self.headers.get("Authorization", "")
        if hmac.compare_digest(value.encode("latin-1"), ("Bearer " + TOKEN).encode("ascii")):
            return True
        self.send_error(401)
        return False

    def do_OPTIONS(self):
        origin = self.headers.get("Origin")
        method = self.headers.get("Access-Control-Request-Method", "")
        requested = {part.strip().lower() for part in self.headers.get("Access-Control-Request-Headers", "").split(",") if part.strip()}
        if origin not in ORIGINS or not requested <= {"content-type", "x-offset", "range", "cache-control"}:
            self.send_error(403)
            return
        self.direct = signed_fields(method, self._target(), None)
        if self.direct is None:
            self.send_error(403)
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", method)
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Offset, Range, Cache-Control")
        self.send_header("Access-Control-Max-Age", "60")
        self.end_headers()

    def _json(self, code, body):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _no_space(self):
        self._json(507, {"message": "На сервере диска нет места"})

    def _health(self):
        with LOCK:
            total, free, floor = disk_space()
            health = {"ok": True, "agent_version": VERSION, "used": OURS, "ours": OURS,
                      "total": total, "free": free, "reserved": remaining_reservations(), "floor": floor}
        health["cert_expires_at"] = CERT_EXPIRES
        self._json(200, health)

    def do_GET(self):
        if self._authorized(True):
            if self._route() == "/health":
                self._health()
            else:
                self._read(False)

    def do_HEAD(self):
        if self._authorized(True):
            self._read(True)

    def _read(self, head):
        path = path_of(self._route())
        if not path:
            self.send_error(404)
            return
        try:
            handle = open(path, "rb")
        except FileNotFoundError:
            self.send_error(404)
            return
        with handle:
            size = os.fstat(handle.fileno()).st_size
            start, end, status = 0, size - 1, 200
            try:
                if self.direct is not None and self.headers.get("Range"):
                    start, end = byte_range(self.headers["Range"], size)
                    status = 206
                elif self.direct is None and self.headers.get("X-Start") is not None:
                    start = int(self.headers["X-Start"])
                    end = min(end, int(self.headers.get("X-End", str(end))))
                    if start < 0 or start > end:
                        raise ValueError
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", "bytes */" + str(size))
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            length = end - start + 1
            self.send_response(status)
            self.send_header("Content-Length", str(length))
            self.send_header("X-Size", str(size))
            if self.direct is not None:
                mime = self.direct["mime"]
                inline = self.direct["d"] == "inline" and mime in INLINE
                name = "".join(c for c in self.direct["name"] if c.isalnum() or c in "._ ()-")
                self.send_header("Content-Type", mime if inline else "application/octet-stream")
                self.send_header("Content-Disposition", ("inline" if inline else "attachment") + "; filename*=UTF-8''" + quote(name or "file"))
                self.send_header("Accept-Ranges", "bytes")
                if status == 206:
                    self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
            self.end_headers()
            if not head:
                handle.seek(start)
                while length:
                    data = handle.read(min(length, 1024 * 1024))
                    if not data:
                        break
                    self.wfile.write(data)
                    length -= len(data)

    def do_POST(self):
        if not self._authorized():
            return
        route = self._route()
        if route not in ("/reserve", "/complete", "/floor"):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1024:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError
            if route == "/floor":
                self._set_floor(body.get("floor"))
                return
            key = "/blob/" + body["key"] + "/" + body["id"]
            path = path_of(key)
            size = body["size"]
            if not path or type(size) != int or not 0 < size <= MAX_FILE:
                raise ValueError
        except (ValueError, TypeError, KeyError):
            self.send_error(400)
            return
        with LOCK:
            try:
                if route == "/reserve":
                    status = self._reserve(key, path, size)
                else:
                    status = self._complete(key, path, size)
            except OSError as error:
                if error.errno not in (errno.ENOSPC, errno.EDQUOT):
                    raise
                status = 507
        if status == 507:
            self._no_space()
        else:
            self._json(status, {"ok": status == 200})

    def _reserve(self, key, path, size):
        expire()
        row = RESERVATIONS.get(key)
        if row:
            return 200 if row[0] == size else 409
        have = size_of(path)
        if have > size:
            return 409
        _, free, floor = disk_space()
        if free - remaining_reservations() - (size - have) < floor:
            return 507
        RESERVATIONS[key] = [size, time.time() + 86400]
        try:
            save_reservations()
        except OSError:
            del RESERVATIONS[key]
            raise
        return 200

    def _complete(self, key, path, size):
        if size_of(path) != size:
            return 409
        row = RESERVATIONS.pop(key, None)
        if row:
            try:
                save_reservations()
            except OSError:
                RESERVATIONS[key] = row
                raise
        return 200

    def _set_floor(self, floor):
        global FLOOR
        if type(floor) != int or (floor != 0 and not GIB <= floor <= 2 ** 53 - 1):
            self.send_error(400)
            return
        # DB remains the source of truth. Persist across reboots on this node.
        with LOCK:
            tmp = os.path.join(ROOT, ".floor.tmp")
            with open(tmp, "w", encoding="ascii") as handle:
                handle.write(str(floor))
            os.replace(tmp, os.path.join(ROOT, ".floor"))
            FLOOR = floor
        self._json(200, {"ok": True})

    def do_PUT(self):
        if not self._authorized(True):
            return
        key = self._route()
        path = path_of(key)
        if not path:
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            offset = int(self.headers.get("X-Offset", "0"))
        except ValueError:
            self.send_error(400)
            return
        if not 0 < length <= CHUNK or offset < 0:
            self.send_error(413)
            return
        data = self.rfile.read(length)
        if len(data) != length:
            self.send_error(400)
            return
        stamp = self.direct is None and self.headers.get("X-Stamp") == "1"
        with LOCK:
            try:
                status, size = self._write(key, path, data, offset, stamp)
            except OSError as error:
                if error.errno not in (errno.ENOSPC, errno.EDQUOT):
                    raise
                status, size = 507, 0
        if status == 507:
            self._no_space()
        else:
            self._json(status, {"ok": status == 200, "size": size})

    def _write(self, key, path, data, offset, stamp):
        global OURS
        have = size_of(path)
        end = offset + len(data)
        row = RESERVATIONS.get(key)
        if stamp:
            if row or end > have or offset != 0:
                return 409, have
        elif not row or row[1] <= time.time() or end > row[0]:
            return 507, have
        elif offset < have and end <= have:
            return 200, have
        elif offset != have:
            return 409, have
        _, free, floor = disk_space()
        if not stamp and free - len(data) < floor:
            return 507, have
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "r+b" if have else "wb") as handle:
                handle.seek(offset)
                handle.write(data)
                handle.flush()
                if not stamp:
                    os.fsync(handle.fileno())
        except OSError as error:
            if error.errno in (errno.ENOSPC, errno.EDQUOT) and not stamp:
                try:
                    os.unlink(path)
                except FileNotFoundError:
                    pass
                OURS = max(0, OURS - have)
            raise
        size = max(have, end)
        OURS += size - have
        return 200, size

    def do_DELETE(self):
        if not self._authorized():
            return
        route = self._route()
        path = path_of(route)
        if not path:
            self.send_error(404)
            return
        with LOCK:
            # Remove data first so an old signed PUT cannot recreate it.
            remove_blob(path)
            if RESERVATIONS.pop(route, None):
                save_reservations()
        self._json(200, {"ok": True})


class Server(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True

    def __init__(self, addr, context):
        self.tls = context
        self.slots = threading.BoundedSemaphore(64)
        self.peers = {}
        self.peer_lock = threading.Lock()
        super().__init__(addr, Handler)

    def process_request(self, request, address):
        with self.peer_lock:
            count = self.peers.get(address[0], 0)
            if count >= 8 or not self.slots.acquire(blocking=False):
                # A short, synchronous TLS handshake only for the bounded accept queue.
                try:
                    request.settimeout(0.2)
                    with self.tls.wrap_socket(request, server_side=True) as conn:
                        conn.sendall(b"HTTP/1.0 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                except (OSError, ssl.SSLError):
                    request.close()
                return
            self.peers[address[0]] = count + 1
        super().process_request(request, address)

    def process_request_thread(self, request, address):
        try:
            request.settimeout(6)
            with self.tls.wrap_socket(request, server_side=True) as conn:
                conn.settimeout(90)
                self.finish_request(conn, address)
        except (OSError, ssl.SSLError):
            pass
        finally:
            request.close()
            with self.peer_lock:
                self.peers[address[0]] -= 1
                if not self.peers[address[0]]:
                    del self.peers[address[0]]
                self.slots.release()


def cleanup():
    while True:
        time.sleep(60)
        with LOCK:
            try:
                expire()
            except OSError:
                pass


def inventory():
    global OURS
    OURS = sum(size_of(os.path.join(folder, name)) for folder, _, files in os.walk(ROOT)
               if re.fullmatch(r"[0-9a-f]{32}", os.path.basename(folder))
               for name in files if PATH.fullmatch("/blob/" + os.path.basename(folder) + "/" + name))


if __name__ == "__main__":
    if PORT in FORBIDDEN or not 1024 <= PORT <= 65535:
        raise SystemExit(2)
    os.umask(0o077)
    os.makedirs(ROOT, exist_ok=True)
    try:
        with open(STATE, encoding="utf-8") as handle:
            RESERVATIONS.update(json.load(handle))
    except FileNotFoundError:
        pass
    try:
        with open(os.path.join(ROOT, ".floor"), encoding="ascii") as handle:
            FLOOR = int(handle.read())
    except FileNotFoundError:
        pass
    inventory()
    expire()
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(CERT, KEY)
    CERT_EXPIRES = ssl.cert_time_to_seconds(ssl._ssl._test_decode_cert(CERT)["notAfter"])
    threading.Thread(target=cleanup, daemon=True).start()
    Server(("0.0.0.0", PORT), context).serve_forever()
`;
