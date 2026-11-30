import base64
import os
import uuid

os.environ.setdefault("AI_SERVICE_TOKEN", "test-token-0123456789")
os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")

import httpx  # noqa: E402
import pytest  # noqa: E402

from app import main  # noqa: E402
from tests.signing import H, SignedClient  # noqa: E402

client = SignedClient(main.app)


def _qdrant_up():
    try:
        return httpx.get(main.settings.qdrant_url + "/readyz", timeout=2).status_code == 200
    except httpx.HTTPError:
        return False


def ingest(tenant, doc, text, version):
    return client.post("/v1/ingest", json={"tenant_id": tenant, "document_id": doc, "filename": "n.txt", "content_base64": base64.b64encode(text.encode()).decode(), "provider": "mock", "index_version": version}, headers=H)


def search(tenant, q):
    return [h["text"] for h in client.post("/v1/search", json={"tenant_id": tenant, "query": q, "k": 5, "provider": "mock"}, headers=H).json()["hits"]]


@pytest.mark.skipif(not _qdrant_up(), reason="qdrant not reachable (runs inside compose network)")
def test_failed_reindex_keeps_previous_index_then_recovery_replaces_it(monkeypatch):
    t, d = str(uuid.uuid4()), str(uuid.uuid4())
    assert ingest(t, d, "alpha original policy text about refunds", 1).status_code == 200
    assert any("alpha original" in x for x in search(t, "refunds policy"))

    real = main.vectors.upsert
    calls = {"n": 0}

    async def flaky(*a, **k):  # write half the replacement then fail
        calls["n"] += 1
        await real(*a, **k)
        raise httpx.ConnectError("qdrant dropped mid-write")
    monkeypatch.setattr(main.vectors, "upsert", flaky)
    assert ingest(t, d, "bravo replacement policy text about refunds", 2).status_code == 502
    after_failure = search(t, "refunds policy")
    assert any("alpha original" in x for x in after_failure)      # previous valid index still served
    assert not any("bravo" in x for x in after_failure)           # partial replacement was rolled back

    monkeypatch.setattr(main.vectors, "upsert", real)              # recovery: retry the same version
    assert ingest(t, d, "bravo replacement policy text about refunds", 2).status_code == 200
    final = search(t, "refunds policy")
    assert any("bravo replacement" in x for x in final) and not any("alpha original" in x for x in final)
