import hashlib
import hmac
import json
import os
import time
import uuid

from fastapi.testclient import TestClient

KEY = os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")
H = {"x-sign-me": "1"}  # sentinel: SignedClient signs only requests that carry it


def sign(method: str, path: str, body: bytes, key: str = None, ts: int = None, nonce: str = None, tenant: str = "-") -> dict:
    ts = str(ts if ts is not None else int(time.time()))
    nonce = nonce or str(uuid.uuid4())
    canon = "\n".join([method.upper(), path, ts, nonce, tenant, hashlib.sha256(body).hexdigest()])
    k = key or KEY
    return {"x-internal-ts": ts, "x-internal-nonce": nonce, "x-internal-tenant": tenant, "x-internal-kid": hashlib.sha256(k.encode()).hexdigest()[:8],
            "x-internal-sig": hmac.new(k.encode(), canon.encode(), hashlib.sha256).hexdigest()}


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
            tenant = "-"
            if body:
                try:
                    tenant = str(json.loads(body).get("tenant_id", "-")).lower()
                except Exception:
                    tenant = "-"
            headers.update(sign(method, url.split("?")[0], body, tenant=tenant))
        return super().request(method, url, headers=headers, **kw)
