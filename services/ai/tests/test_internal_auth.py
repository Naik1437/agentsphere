import json
import os
import time
import uuid

os.environ.setdefault("AI_SERVICE_TOKEN", "test-token-0123456789")
os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")

from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402
from tests.signing import sign  # noqa: E402

raw = TestClient(main.app)  # never signs automatically
TENANT_A, TENANT_B = str(uuid.uuid4()), str(uuid.uuid4())


def post(path: str, payload: dict, headers: dict, body: bytes = None):
    body = body if body is not None else json.dumps(payload, separators=(",", ":")).encode()
    return raw.post(path, content=body, headers={"content-type": "application/json", **headers})


def search_body(tenant):
    return {"tenant_id": tenant, "query": "refund", "k": 1, "provider": "mock"}


def good(path, payload, tenant="-"):
    body = json.dumps(payload, separators=(",", ":")).encode()
    return body, sign("POST", path, body, tenant=tenant)


def test_valid_signature_is_accepted():
    body, h = good("/v1/embed", {"text": "hi", "provider": "mock"})
    assert post("/v1/embed", None, h, body).status_code == 200


def test_unsigned_and_legacy_bearer_token_are_rejected():
    assert post("/v1/embed", {"text": "hi", "provider": "mock"}, {}).status_code == 401
    legacy = {"x-service-token": os.environ["AI_SERVICE_TOKEN"]}
    assert post("/v1/embed", {"text": "hi", "provider": "mock"}, legacy).status_code == 401


def test_wrong_key_is_rejected():
    body = json.dumps({"text": "hi", "provider": "mock"}, separators=(",", ":")).encode()
    h = sign("POST", "/v1/embed", body, key="some-other-signing-key-0123456789abcdefgh")
    assert post("/v1/embed", None, h, body).status_code == 401


def test_tampering_with_the_tenant_id_in_the_body_is_detected():
    body_a, h = good("/v1/search", search_body(TENANT_A), tenant=TENANT_A)
    # attacker keeps the valid signature for tenant A but swaps in tenant B
    body_b = body_a.replace(TENANT_A.encode(), TENANT_B.encode())
    assert body_b != body_a
    assert post("/v1/search", None, h, body_b).status_code == 401
    assert post("/v1/search", None, h, body_a).status_code in (200, 502)  # untampered passes auth (502 only if Qdrant is down)


def test_signature_is_bound_to_the_path():
    body, h = good("/v1/embed", {"text": "hi", "provider": "mock"})
    assert post("/v1/generate", None, h, body).status_code == 401


def test_expired_timestamp_is_rejected():
    body = json.dumps({"text": "hi", "provider": "mock"}, separators=(",", ":")).encode()
    h = sign("POST", "/v1/embed", body, ts=int(time.time()) - 600)
    assert post("/v1/embed", None, h, body).status_code == 401


def test_replayed_request_is_rejected():
    body, h = good("/v1/embed", {"text": "hi", "provider": "mock"})
    assert post("/v1/embed", None, h, body).status_code == 200
    assert post("/v1/embed", None, h, body).status_code == 401  # same nonce


def test_public_probes_stay_unauthenticated():
    assert raw.get("/health").status_code == 200
    assert raw.get("/metrics").status_code == 200


def test_signed_tenant_must_equal_the_body_tenant():
    # a correctly signed request FOR tenant A that carries tenant B's id in the body is refused (cannot read/write another tenant)
    body, h = good("/v1/search", search_body(TENANT_B), tenant=TENANT_A)
    assert post("/v1/search", None, h, body).status_code == 403
    body, h = good("/v1/ingest", {"tenant_id": TENANT_B, "document_id": str(uuid.uuid4()), "filename": "a.txt", "content_base64": "aGk=", "provider": "mock"}, tenant=TENANT_A)
    assert post("/v1/ingest", None, h, body).status_code == 403
    body, h = good("/v1/search", search_body(TENANT_A), tenant="-")  # unbound caller cannot act on a tenant at all
    assert post("/v1/search", None, h, body).status_code == 403


def test_key_rotation_previous_key_accepted_then_retired(monkeypatch):
    old = "previous-signing-key-0123456789abcdefgh"
    body = json.dumps({"text": "hi", "provider": "mock"}, separators=(",", ":")).encode()
    monkeypatch.setattr(main.settings, "internal_signing_key_previous", old)
    assert post("/v1/embed", None, sign("POST", "/v1/embed", body, key=old), body).status_code == 200  # signed with the previous key
    monkeypatch.setattr(main.settings, "internal_signing_key_previous", "")
    assert post("/v1/embed", None, sign("POST", "/v1/embed", body, key=old), body).status_code == 401  # retired
