import os

os.environ.setdefault("AI_SERVICE_TOKEN", "test-token-0123456789")
os.environ.setdefault("INTERNAL_SIGNING_KEY", "test-internal-signing-key-0123456789abcdef")

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402

from tests.signing import H, SignedClient  # noqa: E402

client = SignedClient(main.app)


def test_health_open():
    assert client.get("/health").json() == {"status": "ok"}


def test_requires_token():
    assert client.post("/v1/generate", json={"prompt": "hi"}).status_code == 401
    assert client.post("/v1/generate", json={"prompt": "hi"}, headers={"x-service-token": "wrong-wrong-wrong-1"}).status_code == 401


def test_validation_rejects_bad_input():
    assert client.post("/v1/generate", json={"prompt": ""}, headers=H).status_code == 422
    assert client.post("/v1/generate", json={"prompt": "x", "provider": "evil"}, headers=H).status_code == 422


def test_mock_is_deterministic_and_labeled():
    a = client.post("/v1/generate", json={"prompt": "hello world", "provider": "mock"}, headers=H).json()
    b = client.post("/v1/generate", json={"prompt": "hello world", "provider": "mock"}, headers=H).json()
    assert a == b and a["mock"] is True


def test_mock_embedding_is_768d():
    r = client.post("/v1/embed", json={"text": "abc", "provider": "mock"}, headers=H).json()
    assert r["dimensions"] == 768


def test_ollama_outage_falls_back_to_labeled_mock(monkeypatch):
    async def boom(*_a):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(main, "ollama_generate", boom)
    r = client.post("/v1/generate", json={"prompt": "hi"}, headers=H).json()
    assert r["mock"] is True and r["fallback_from"] == "ollama"


def test_ollama_outage_without_fallback_is_502(monkeypatch):
    async def boom(*_a):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(main, "ollama_generate", boom)
    assert client.post("/v1/generate", json={"prompt": "hi", "allow_fallback": False}, headers=H).status_code == 502
