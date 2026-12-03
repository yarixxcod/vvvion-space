import errno
import hashlib
import hmac
import http.client
import importlib.util
import json
import os
import ssl
import threading
import time
import unittest
from urllib.parse import urlencode, urlsplit
from unittest.mock import patch

base = os.environ["MEGA_TEST_DIR"]
os.environ.update(MEGA_ROOT=base + "/data", MEGA_PORT="8742",
                  MEGA_CERT=base + "/cert.pem", MEGA_KEY=base + "/key.pem")
spec = importlib.util.spec_from_file_location("agent", base + "/agent.py")
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)
os.makedirs(agent.ROOT)
agent.CERT_EXPIRES = int(time.time()) + 86400
KEY = "1" * 32
ID = os.environ["MEGA_TEST_ID"]
PATH = "/blob/" + KEY + "/" + ID
ADMIN = {"Authorization": "Bearer " + agent.TOKEN}
MIRROR = {"Origin": "https://rus.vvvion.space"}


def url(method, offset=None, length=None, exp=None, parts=None):
    exp = str(exp if exp is not None else int(time.time()) + 300)
    fields = {"exp": exp, "name": "sample.pdf", "d": "inline", "mime": "application/pdf"}
    payload = [method, PATH, exp, fields["name"], fields["d"], fields["mime"]]
    if method == "PUT":
        fields.update(off=str(offset), len=str(length))
        payload.extend([fields["off"], fields["len"]])
    message = json.dumps(payload if parts is None else parts, separators=(",", ":")).encode()
    fields["sig"] = hmac.new(agent.SIGNING_KEY, message, hashlib.sha256).hexdigest()
    return PATH + "?" + urlencode(fields)


class AgentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(agent.CERT, agent.KEY)
        cls.server = agent.Server(("127.0.0.1", 0), ctx)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def setUp(self):
        self.req("DELETE", PATH, headers=ADMIN)
        self.space = patch.object(agent, "disk_space", return_value=(100 * agent.GIB, 50 * agent.GIB, 5 * agent.GIB))
        self.space.start()
        self.addCleanup(self.space.stop)

    def req(self, method, target, body=None, headers=None):
        ctx = ssl.create_default_context(cafile=agent.CERT)
        conn = http.client.HTTPSConnection("127.0.0.1", self.port, context=ctx, timeout=3)
        try:
            conn.request(method, target, body, headers or {})
            response = conn.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            conn.close()

    def reserve(self, size, route="/reserve"):
        return self.req("POST", route, json.dumps({"key": KEY, "id": ID, "size": size}), ADMIN)[0]

    def test_tls_and_reserve(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        with self.assertRaises(OSError):
            conn.request("GET", "/health")
            conn.getresponse()
        conn.close()
        self.assertEqual(self.reserve(5), 200)
        self.assertEqual(self.reserve(5), 200)
        self.assertEqual(self.reserve(6), 409)
        self.assertEqual(self.req("PUT", PATH, b"123456", ADMIN)[0], 507)
        self.assertEqual(self.req("PUT", PATH, b"12345", ADMIN)[0], 200)
        self.assertEqual(self.reserve(5, "/complete"), 200)
        self.assertEqual(self.req("PUT", PATH, b"x", ADMIN)[0], 507)
        self.assertEqual(self.req("GET", PATH, headers=ADMIN)[2], b"12345")

    def test_cors_signatures_and_ranges(self):
        self.assertEqual(self.reserve(8), 200)
        signed = url("PUT", 0, 8)
        pre = {**MIRROR, "Access-Control-Request-Method": "PUT",
               "Access-Control-Request-Headers": "x-offset,content-type"}
        for origin in ("https://vvvion.space", "https://www.vvvion.space", "https://rus.vvvion.space"):
            status, headers, _ = self.req("OPTIONS", signed, headers={**pre, "Origin": origin})
            self.assertEqual(status, 204)
            self.assertEqual(headers["Access-Control-Allow-Origin"], origin)
            self.assertEqual(headers["Vary"], "Origin")
            self.assertNotIn("Access-Control-Allow-Credentials", headers)
        for origin in ("https://ru.vvvion.space", "https://vvvion.space.attacker.com", "null"):
            self.assertEqual(self.req("OPTIONS", signed, headers={**pre, "Origin": origin})[0], 403)
        self.assertEqual(self.req("OPTIONS", "/health", headers=pre)[0], 403)
        self.assertEqual(self.req("PUT", signed, b"", {**MIRROR, "X-Offset": "1"})[0], 403)
        self.assertEqual(self.req("PUT", signed, b"%PDFtest", {**MIRROR, "X-Offset": "0"})[0], 200)
        self.assertEqual(self.reserve(8, "/complete"), 200)
        node_url = urlsplit(os.environ["MEGA_TEST_URL"])
        target = node_url.path + "?" + node_url.query
        status, headers, body = self.req("GET", target, headers={**MIRROR, "Range": "bytes=1-3"})
        self.assertEqual((status, headers["Content-Range"], body), (206, "bytes 1-3/8", b"PDF"))
        self.assertTrue(headers["Content-Disposition"].startswith("inline;"))
        self.assertEqual(self.req("HEAD", target, headers=MIRROR)[0], 403)
        self.assertEqual(self.req("HEAD", url("HEAD"), headers=MIRROR)[0], 200)
        self.assertEqual(self.req("GET", target.replace("mime=application", "mime=image"))[0], 403)
        self.assertEqual(self.req("GET", target.replace(ID, ID.replace("a1", "b1")))[0], 403)
        self.assertEqual(self.req("GET", target.replace("d=inline", "d=attachment"))[0], 403)
        self.assertEqual(self.req("GET", url("GET", exp=int(time.time()) - 61))[0], 403)
        self.assertEqual(self.req("GET", url("GET", exp=int(time.time()) - 59))[0], 200)
        self.assertEqual(self.req("GET", url("GET", parts=["wrong key"]))[0], 403)

    def test_enospc_and_expiry(self):
        with patch.object(agent, "disk_space", return_value=(100, 10, 10)):
            self.assertEqual(self.reserve(5), 507)
        self.assertEqual(self.reserve(5), 200)
        self.assertEqual(self.req("PUT", PATH, b"12", ADMIN)[0], 200)
        with patch.object(agent.os, "fsync", side_effect=OSError(errno.ENOSPC, "test")):
            self.assertEqual(self.req("PUT", PATH, b"345", {**ADMIN, "X-Offset": "2"})[0], 507)
        self.assertEqual(self.req("HEAD", PATH, headers=ADMIN)[0], 404)
        self.assertEqual(self.req("PUT", PATH, b"12", ADMIN)[0], 200)
        with agent.LOCK:
            agent.RESERVATIONS[PATH][1] = 0
            agent.expire()
        self.assertEqual(self.req("HEAD", PATH, headers=ADMIN)[0], 404)
        self.assertEqual(json.loads(self.req("GET", "/health", headers=ADMIN)[2])["reserved"], 0)


if __name__ == "__main__":
    unittest.main()
