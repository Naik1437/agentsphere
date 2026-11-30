import asyncio
import base64
import collections
import hashlib
import hmac
import json
import logging
import re
import time
import uuid

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings

from . import extract
from .vector import Vectors, check_id

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("ai")


class Settings(BaseSettings):
    ai_service_token: str = Field(default="", description="legacy; no longer accepted for /v1 calls")
    internal_signing_key: str = Field(min_length=32)
    ollama_url: str = "http://host.docker.internal:11434"
    ollama_chat_model: str = "qwen2.5:1.5b"
    ollama_embed_model: str = "nomic-embed-text"
    ollama_timeout_s: float = 60.0
    ollama_max_attempts: int = 2  # bounded retry: generation has no side effects
    qdrant_url: str = "http://qdrant:6333"
    max_output_chars: int = 4000


settings = Settings()
app = FastAPI(title="AgentSphere AI service", version="0.2.0")
vectors = Vectors(settings.qdrant_url)

METRICS: dict = collections.Counter()


@app.middleware("http")
async def request_id(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    start = time.time()
    response = await call_next(request)
    response.headers["x-request-id"] = rid
    METRICS[f'ai_http_requests_total{{status="{response.status_code}"}}'] += 1
    log.info("request %s %s %s %dms", request.method, request.url.path, response.status_code, (time.time() - start) * 1000)
    return response


_seen_nonces: dict[str, float] = {}
SKEW_SECONDS = 60


async def require_token(request: Request):
    """Authenticate an internal request: HMAC over method, path, timestamp, nonce and the SHA-256 of the exact body.
    The tenant id travels in the signed body, so it cannot be changed, replayed (nonce cache) or forged without the key."""
    ts = request.headers.get("x-internal-ts", "")
    nonce = request.headers.get("x-internal-nonce", "")
    sig = request.headers.get("x-internal-sig", "")
    if not (ts.isdigit() and 8 <= len(nonce) <= 64 and len(sig) == 64):
        raise HTTPException(status_code=401, detail="unauthorized")
    if abs(time.time() - int(ts)) > SKEW_SECONDS:
        raise HTTPException(status_code=401, detail="unauthorized")
    body = await request.body()
    canon = "\n".join([request.method.upper(), request.url.path, ts, nonce, hashlib.sha256(body).hexdigest()])
    expected = hmac.new(settings.internal_signing_key.encode(), canon.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        METRICS["ai_internal_auth_failures_total"] += 1
        raise HTTPException(status_code=401, detail="unauthorized")
    now = time.time()
    for k in [k for k, v in _seen_nonces.items() if v < now - SKEW_SECONDS * 2]:
        _seen_nonces.pop(k, None)
    if nonce in _seen_nonces:  # replay
        METRICS["ai_internal_auth_failures_total"] += 1
        raise HTTPException(status_code=401, detail="unauthorized")
    _seen_nonces[nonce] = now


class GenerateIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=8000)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")
    allow_fallback: bool = True
    max_tokens: int = Field(default=128, ge=1, le=1024)


class EmbedIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")


class IngestIn(BaseModel):
    tenant_id: str
    document_id: str
    filename: str = Field(min_length=1, max_length=255)
    content_base64: str = Field(min_length=1, max_length=extract.MAX_BYTES * 2)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")


class SearchIn(BaseModel):
    tenant_id: str
    query: str = Field(min_length=1, max_length=2000)
    k: int = Field(default=4, ge=1, le=10)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")


def sanitize_output(text: str) -> str:
    """Model output is untrusted: strip control chars, cap length."""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text or "")
    return text[: settings.max_output_chars]


def mock_generate(prompt: str) -> dict:
    # Deterministic, clearly labeled mock: NOT a model. Token counts are ESTIMATES (word counts).
    text = f"[mock] echo: {prompt[:200]}"
    return {"provider": "mock", "model": "mock-deterministic", "mock": True, "text": text,
            "usage": {"prompt_tokens": len(prompt.split()), "completion_tokens": len(text.split()), "source": "estimate"}}


def mock_embed(text: str) -> list[float]:
    import hashlib
    # word-hash bag so similar texts are near each other: deterministic, NOT semantic
    v = [0.0] * 768
    for w in re.findall(r"\w+", text.lower()):
        h = hashlib.sha256(w.encode()).digest()
        v[int.from_bytes(h[:2], "big") % 768] += 1.0
    n = sum(x * x for x in v) ** 0.5 or 1.0
    return [x / n for x in v]


async def ollama_generate(prompt: str, max_tokens: int = 128) -> dict:
    async with httpx.AsyncClient(timeout=settings.ollama_timeout_s) as c:
        for attempt in range(settings.ollama_max_attempts):
            try:
                r = await c.post(f"{settings.ollama_url}/api/generate", json={"model": settings.ollama_chat_model, "prompt": prompt, "stream": False, "options": {"num_predict": max_tokens}})
                r.raise_for_status()
                d = r.json()
                return {"provider": "ollama", "model": settings.ollama_chat_model, "mock": False, "text": d.get("response", ""),
                        "usage": {"prompt_tokens": d.get("prompt_eval_count", 0), "completion_tokens": d.get("eval_count", 0), "source": "provider"}}
            except (httpx.HTTPError, ValueError):
                if attempt == settings.ollama_max_attempts - 1:
                    raise
                await asyncio.sleep(0.2 * (attempt + 1))


async def ollama_embed(texts: list[str]) -> list[list[float]]:
    async with httpx.AsyncClient(timeout=settings.ollama_timeout_s) as c:
        r = await c.post(f"{settings.ollama_url}/api/embed", json={"model": settings.ollama_embed_model, "input": texts})
        r.raise_for_status()
        embs = r.json()["embeddings"]
    if len(embs) != len(texts) or any(len(e) != 768 for e in embs):
        raise ValueError("unexpected embedding shape")
    return embs


async def embed_many(texts: list[str], provider: str) -> list[list[float]]:
    if provider == "mock":
        return [mock_embed(t) for t in texts]
    out: list[list[float]] = []
    for i in range(0, len(texts), 16):
        out += await ollama_embed(texts[i:i + 16])
    return out


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready():
    checks = {}
    async with httpx.AsyncClient(timeout=3) as c:
        try:
            checks["qdrant"] = "ok" if (await c.get(f"{settings.qdrant_url}/readyz")).status_code == 200 else "down"
        except httpx.HTTPError:
            checks["qdrant"] = "down"
    ok = all(v == "ok" for v in checks.values())
    if not ok:
        raise HTTPException(status_code=503, detail=checks)
    return {"status": "ready", "checks": checks}


@app.get("/metrics", response_class=PlainTextResponse)
async def metrics():
    return "\n".join(f"{k} {v}" for k, v in sorted(METRICS.items())) + "\n"


@app.get("/v1/providers/health", dependencies=[Depends(require_token)])
async def providers_health():
    out = {"mock": {"status": "ok"}}
    async with httpx.AsyncClient(timeout=3) as c:
        try:
            r = await c.get(f"{settings.ollama_url}/api/tags")
            names = [m["name"] for m in r.json().get("models", [])]
            out["ollama"] = {"status": "ok", "models": names,
                             "chat_model_present": any(n.startswith(settings.ollama_chat_model) for n in names),
                             "embed_model_present": any(n.startswith(settings.ollama_embed_model) for n in names)}
        except (httpx.HTTPError, ValueError):
            out["ollama"] = {"status": "down"}
    return out


@app.post("/v1/generate", dependencies=[Depends(require_token)])
async def generate(body: GenerateIn):
    METRICS[f'ai_generate_total{{provider="{body.provider}"}}'] += 1
    if body.provider == "mock":
        r = mock_generate(body.prompt)
    else:
        try:
            r = await ollama_generate(body.prompt, body.max_tokens)
        except (httpx.HTTPError, ValueError):
            METRICS["ai_provider_failures_total{provider=\"ollama\"}"] += 1
            if not body.allow_fallback:
                raise HTTPException(status_code=502, detail="provider_unavailable")
            METRICS["ai_fallback_total"] += 1
            r = mock_generate(body.prompt)
            r["fallback_from"] = "ollama"
    r["text"] = sanitize_output(r["text"])
    return r


@app.post("/v1/generate/stream", dependencies=[Depends(require_token)])
async def generate_stream(body: GenerateIn):
    """Server-sent events: {"token":...} frames then a final {"done":true,"usage":{...}} frame."""
    async def events():
        sent = 0
        if body.provider == "ollama":
            try:
                async with httpx.AsyncClient(timeout=settings.ollama_timeout_s) as c:
                    async with c.stream("POST", f"{settings.ollama_url}/api/generate", json={"model": settings.ollama_chat_model, "prompt": body.prompt, "stream": True, "options": {"num_predict": body.max_tokens}}) as r:
                        r.raise_for_status()
                        async for line in r.aiter_lines():
                            if not line:
                                continue
                            d = json.loads(line)
                            tok = sanitize_output(d.get("response", ""))
                            if tok and sent < settings.max_output_chars:
                                sent += len(tok)
                                yield f"data: {json.dumps({'token': tok})}\n\n"
                            if d.get("done"):
                                u = {"prompt_tokens": d.get("prompt_eval_count", 0), "completion_tokens": d.get("eval_count", 0), "source": "provider"}
                                yield f"data: {json.dumps({'done': True, 'provider': 'ollama', 'model': settings.ollama_chat_model, 'mock': False, 'usage': u})}\n\n"
                                return
                return
            except (httpx.HTTPError, ValueError):
                METRICS["ai_provider_failures_total{provider=\"ollama\"}"] += 1
                if sent or not body.allow_fallback:
                    yield f"data: {json.dumps({'error': 'provider_unavailable'})}\n\n"
                    return
                METRICS["ai_fallback_total"] += 1
        m = mock_generate(body.prompt)
        for w in m["text"].split(" "):
            yield f"data: {json.dumps({'token': w + ' '})}\n\n"
        yield f"data: {json.dumps({'done': True, 'provider': 'mock', 'model': m['model'], 'mock': True, 'usage': m['usage'], 'fallback_from': 'ollama' if body.provider == 'ollama' else None})}\n\n"
    return StreamingResponse(events(), media_type="text/event-stream")


@app.post("/v1/embed", dependencies=[Depends(require_token)])
async def embed(body: EmbedIn):
    if body.provider == "mock":
        v = mock_embed(body.text)
        return {"provider": "mock", "mock": True, "dimensions": len(v), "embedding": v}
    try:
        v = (await ollama_embed([body.text]))[0]
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(status_code=502, detail="provider_unavailable")
    return {"provider": "ollama", "mock": False, "model": settings.ollama_embed_model, "dimensions": len(v), "embedding": v}


@app.post("/v1/ingest", dependencies=[Depends(require_token)])
async def ingest(body: IngestIn):
    """Validate -> extract -> chunk -> embed -> (re)index in the tenant's collection. Idempotent per document."""
    t0 = time.time()
    try:
        tenant, doc = check_id(body.tenant_id), check_id(body.document_id)
        data = base64.b64decode(body.content_base64, validate=True)
        text, meta = extract.extract_text(body.filename, data)
    except extract.IngestError as e:
        raise HTTPException(status_code=422, detail={"code": e.code, "message": str(e)})
    except ValueError:
        raise HTTPException(status_code=422, detail={"code": "bad_request", "message": "invalid id or base64"})
    chunks = extract.chunk_text(text)
    try:
        embs = await embed_many(chunks, body.provider)
        await vectors.ensure(tenant)
        await vectors.delete_document(tenant, doc)  # re-index replaces, never duplicates
        ids = await vectors.upsert(tenant, doc, body.provider, [(i, c, e) for i, (c, e) in enumerate(zip(chunks, embs))])
    except (httpx.HTTPError, ValueError, KeyError):
        METRICS["ai_ingest_failures_total"] += 1
        raise HTTPException(status_code=502, detail={"code": "dependency_unavailable", "message": "embedding or vector store unavailable"})
    METRICS["ai_ingest_chunks_total"] += len(chunks)
    return {"metadata": meta, "provider": body.provider, "chunks": [{"ordinal": i, "text": c, "pointId": ids[i]} for i, c in enumerate(chunks)],
            "elapsed_ms": int((time.time() - t0) * 1000)}


@app.post("/v1/search", dependencies=[Depends(require_token)])
async def search(body: SearchIn):
    try:
        tenant = check_id(body.tenant_id)
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid tenant")
    try:
        (qv,) = await embed_many([body.query], body.provider)
        hits = await vectors.search(tenant, qv, body.k, body.provider)
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(status_code=502, detail="dependency_unavailable")
    return {"hits": hits, "provider": body.provider}


# ---- Sandbox tool API (a stand-in "external" service; NOT a real third party) ----
_idem: dict[str, dict] = {}
ORDERS = {"A-1001": {"status": "shipped", "total": 42.5}, "A-1002": {"status": "processing", "total": 19.0}}


@app.get("/v1/sandbox/orders/{order_id}", dependencies=[Depends(require_token)])
async def sandbox_order(order_id: str):
    o = ORDERS.get(order_id)
    if not o:
        raise HTTPException(status_code=404, detail="order_not_found")
    return {"sandbox": True, "orderId": order_id, **o}


@app.post("/v1/sandbox/refunds", dependencies=[Depends(require_token)])
async def sandbox_refund(payload: dict, idempotency_key: str = Header(min_length=8, max_length=100)):
    if idempotency_key in _idem:  # replay => same result, no second refund
        return {**_idem[idempotency_key], "replayed": True}
    METRICS["ai_sandbox_refunds_total"] += 1
    res = {"sandbox": True, "refundId": str(uuid.uuid4()), "orderId": str(payload.get("orderId", ""))[:40], "replayed": False}
    _idem[idempotency_key] = res
    return res
