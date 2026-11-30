import base64
import io
import os
import uuid
import zipfile

os.environ.setdefault("AI_SERVICE_TOKEN", "test-token-0123456789")
os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")

import httpx  # noqa: E402
import pytest  # noqa: E402
from docx import Document  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import extract, main  # noqa: E402

from tests.signing import H, SignedClient  # noqa: E402

client = SignedClient(main.app)

def make_pdf(text: str) -> bytes:
    stream = f"BT /F1 12 Tf 20 50 Td ({text}) Tj ET".encode()
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
            b"<</Length %d>>\nstream\n" % len(stream) + stream + b"\nendstream", b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offs)
    return out + b"trailer<</Root 1 0 R/Size 6>>\nstartxref\n%d\n%%%%EOF" % x


MIN_PDF = make_pdf("Refunds take five days")


def make_docx(text: str) -> bytes:
    d = Document()
    d.add_paragraph(text)
    b = io.BytesIO()
    d.save(b)
    return b.getvalue()


def test_txt_pdf_docx_extraction():
    t, m = extract.extract_text("a.txt", b"Hello policy world")
    assert t == "Hello policy world" and m["format"] == "txt"
    t, m = extract.extract_text("a.pdf", MIN_PDF)
    assert "Refunds take five days" in t and m["pages"] == 1
    t, m = extract.extract_text("a.docx", make_docx("Shipping takes two days"))
    assert "Shipping takes two days" in t


@pytest.mark.parametrize("name,data,code", [
    ("a.exe", b"MZ", "unsupported_type"),
    ("a.txt", b"", "empty_file"),
    ("a.pdf", b"not a pdf", "type_mismatch"),
    ("a.docx", b"not zip", "type_mismatch"),
    ("a.txt", b"x" * (extract.MAX_BYTES + 1), "too_large"),
    ("a.pdf", b"%PDF-1.4 garbage", "parse_failed"),
])
def test_rejections(name, data, code):
    with pytest.raises(extract.IngestError) as e:
        extract.extract_text(name, data)
    assert e.value.code == code


def test_zip_bomb_guard():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b"0" * (extract.MAX_DOCX_UNCOMPRESSED + 1))
    with pytest.raises(extract.IngestError) as e:
        extract.extract_text("bomb.docx", b.getvalue())
    assert e.value.code == "zip_bomb"


def test_chunking_overlap_and_coverage():
    text = " ".join(f"w{i}" for i in range(2000))
    ch = extract.chunk_text(text, 400, 50)
    assert all(len(c) <= 400 for c in ch) and len(ch) > 5
    assert set(text.split()) <= set(" ".join(ch).split())  # no word lost
    assert ch == extract.chunk_text(text, 400, 50)  # deterministic


def test_output_sanitized(monkeypatch):
    async def evil(_p, _m=128):
        return {"provider": "ollama", "model": "m", "mock": False, "text": "ok\x00\x07" + "A" * 9000, "usage": {"prompt_tokens": 1, "completion_tokens": 1, "source": "provider"}}
    monkeypatch.setattr(main, "ollama_generate", evil)
    r = client.post("/v1/generate", json={"prompt": "x"}, headers=H).json()
    assert "\x00" not in r["text"] and len(r["text"]) <= 4000


def test_usage_source_distinguishes_real_from_estimate(monkeypatch):
    m = client.post("/v1/generate", json={"prompt": "a b c", "provider": "mock"}, headers=H).json()
    assert m["usage"]["source"] == "estimate"

    async def real(_p, _m=128):
        return {"provider": "ollama", "model": "m", "mock": False, "text": "t", "usage": {"prompt_tokens": 5, "completion_tokens": 2, "source": "provider"}}
    monkeypatch.setattr(main, "ollama_generate", real)
    assert client.post("/v1/generate", json={"prompt": "x"}, headers=H).json()["usage"]["source"] == "provider"


def test_stream_mock_and_fallback(monkeypatch):
    r = client.post("/v1/generate/stream", json={"prompt": "hello there", "provider": "mock"}, headers=H)
    assert r.status_code == 200 and '"done": true' in r.text and "token" in r.text

    class Boom:
        def __init__(self, *a, **k): ...
        async def __aenter__(self): raise httpx.ConnectError("down")
        async def __aexit__(self, *a): ...
    monkeypatch.setattr(main.httpx, "AsyncClient", Boom)
    r = client.post("/v1/generate/stream", json={"prompt": "hello"}, headers=H)
    assert '"fallback_from": "ollama"' in r.text
    r = client.post("/v1/generate/stream", json={"prompt": "hello", "allow_fallback": False}, headers=H)
    assert "provider_unavailable" in r.text


def test_ollama_retry_is_bounded(monkeypatch):
    calls = {"n": 0}

    class C:
        def __init__(self, *a, **k): ...
        async def __aenter__(self): return self
        async def __aexit__(self, *a): ...
        async def post(self, *a, **k):
            calls["n"] += 1
            raise httpx.ReadTimeout("slow")
    monkeypatch.setattr(main.httpx, "AsyncClient", C)
    r = client.post("/v1/generate", json={"prompt": "x", "allow_fallback": False}, headers=H)
    assert r.status_code == 502 and calls["n"] == main.settings.ollama_max_attempts


def test_ingest_validation_errors():
    body = {"tenant_id": str(uuid.uuid4()), "document_id": str(uuid.uuid4()), "filename": "a.exe", "content_base64": base64.b64encode(b"MZ").decode(), "provider": "mock"}
    r = client.post("/v1/ingest", json=body, headers=H)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "unsupported_type"
    r = client.post("/v1/ingest", json={**body, "filename": "a.txt", "tenant_id": "../etc"}, headers=H)
    assert r.status_code == 422


def test_sandbox_refund_idempotent():
    k = {**H, "idempotency-key": "idem-" + uuid.uuid4().hex}
    a = client.post("/v1/sandbox/refunds", json={"orderId": "A-1001"}, headers=k).json()
    b = client.post("/v1/sandbox/refunds", json={"orderId": "A-1001"}, headers=k).json()
    assert a["refundId"] == b["refundId"] and b["replayed"] is True


def _qdrant_up():
    try:
        return httpx.get(main.settings.qdrant_url + "/readyz", timeout=2).status_code == 200
    except httpx.HTTPError:
        return False


@pytest.mark.skipif(not _qdrant_up(), reason="qdrant not reachable (runs inside compose network)")
def test_integration_tenant_isolation_and_idempotent_reindex():
    ta, tb, doc = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    body = lambda t, d, txt: {"tenant_id": t, "document_id": d, "filename": "n.txt", "content_base64": base64.b64encode(txt.encode()).decode(), "provider": "mock"}
    secret = "The vault passphrase is zebra marmalade eleven"
    assert client.post("/v1/ingest", json=body(ta, doc, secret), headers=H).status_code == 200
    assert client.post("/v1/ingest", json=body(ta, doc, secret), headers=H).status_code == 200  # re-index
    tb_doc = str(uuid.uuid4())
    assert client.post("/v1/ingest", json=body(tb, tb_doc, "Tenant B public pricing notes"), headers=H).status_code == 200
    hits_a = client.post("/v1/search", json={"tenant_id": ta, "query": "vault passphrase", "provider": "mock"}, headers=H).json()["hits"]
    assert len(hits_a) == 1 and "zebra" in hits_a[0]["text"]  # one point: re-index did not duplicate
    hits_b = client.post("/v1/search", json={"tenant_id": tb, "query": "vault passphrase zebra marmalade", "provider": "mock"}, headers=H).json()["hits"]
    assert all("zebra" not in h["text"] for h in hits_b) and all(h["documentId"] == tb_doc for h in hits_b)
