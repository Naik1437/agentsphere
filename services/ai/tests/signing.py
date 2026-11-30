import hashlib
import hmac
import json
import os
import time
import uuid

from fastapi.testclient import TestClient

KEY = os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")
H = {"x-sign-me": "1"}  # sentinel: SignedClient signs only requests that carry it


def sign(method: str, path: str, body: bytes, key: str = None, ts: int = None, nonce: str = None) -> dict:
    ts = str(ts if ts is not None else int(time.time()))
    nonce = nonce or str(uuid.uuid4())
    canon = "\n".join([method.upper(), path, ts, nonce, hashlib.sha256(body).hexdigest()])
    return {"x-internal-ts": ts, "x-internal-nonce": nonce, "x-internal-sig": hmac.new((key or KEY).encode(), canon.encode(), hashlib.sha256).hexdigest()}


class SignedClient(TestClient):
    def request(self, method, url, **kw):
        headers = dict(kw.pop("headers", None) or {})
        if headers.pop("x-sign-me", None):
            body = b""
            if "json" in kw:
                body = json.dumps(kw.pop("json"), separators=(",", ":")).encode()
                kw["content"] = body
                headers["content-type"] = "application/json"
            elif "content" in kw:
                body = kw["content"] if isinstance(kw["content"], bytes) else kw["content"].encode()
            headers.update(sign(method, url.split("?")[0], body))
        return super().request(method, url, headers=headers, **kw)
