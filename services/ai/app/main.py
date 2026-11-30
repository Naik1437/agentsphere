import hmac
import logging
import time
import uuid

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("ai")


class Settings(BaseSettings):
    ai_service_token: str = Field(min_length=16)
    ollama_url: str = "http://host.docker.internal:11434"
    ollama_chat_model: str = "qwen2.5:1.5b"
    ollama_embed_model: str = "nomic-embed-text"
    ollama_timeout_s: float = 60.0
    qdrant_url: str = "http://qdrant:6333"


settings = Settings()  # fails fast on missing/short token
app = FastAPI(title="AgentSphere AI service", version="0.1.0")


@app.middleware("http")
async def request_id(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    start = time.time()
    response = await call_next(request)
    response.headers["x-request-id"] = rid
    log.info("request %s %s %s %dms", request.method, request.url.path, response.status_code, (time.time() - start) * 1000)
    return response


def require_token(x_service_token: str | None = Header(default=None)):
    if not x_service_token or not hmac.compare_digest(x_service_token, settings.ai_service_token):
        raise HTTPException(status_code=401, detail="unauthorized")


class GenerateIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=8000)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")
    allow_fallback: bool = True


class EmbedIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    provider: str = Field(default="ollama", pattern="^(ollama|mock)$")


def mock_generate(prompt: str) -> dict:
    # Deterministic, clearly labeled mock: NOT a model.
    return {
        "provider": "mock", "model": "mock-deterministic", "mock": True,
        "text": f"[mock] echo: {prompt[:200]}",
        "usage": {"prompt_tokens": len(prompt.split()), "completion_tokens": len(prompt[:200].split()) + 2},
    }


def mock_embed(text: str) -> list[float]:
    import hashlib
    h = hashlib.sha256(text.encode()).digest()
    return [(h[i % 32] / 255.0) - 0.5 for i in range(768)]


async def ollama_generate(prompt: str) -> dict:
    async with httpx.AsyncClient(timeout=settings.ollama_timeout_s) as c:
        for attempt in range(2):  # one retry; generation is idempotent (no side effects)
            try:
                r = await c.post(f"{settings.ollama_url}/api/generate", json={"model": settings.ollama_chat_model, "prompt": prompt, "stream": False, "options": {"num_predict": 128}})
                r.raise_for_status()
                d = r.json()
                return {
                    "provider": "ollama", "model": settings.ollama_chat_model, "mock": False, "text": d.get("response", ""),
                    "usage": {"prompt_tokens": d.get("prompt_eval_count", 0), "completion_tokens": d.get("eval_count", 0)},
                }
            except (httpx.HTTPError, ValueError):
                if attempt == 1:
                    raise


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
    if body.provider == "mock":
        return mock_generate(body.prompt)
    try:
        return await ollama_generate(body.prompt)
    except (httpx.HTTPError, ValueError):
        if body.allow_fallback:
            r = mock_generate(body.prompt)
            r["fallback_from"] = "ollama"
            return r
        raise HTTPException(status_code=502, detail="provider_unavailable")


@app.post("/v1/embed", dependencies=[Depends(require_token)])
async def embed(body: EmbedIn):
    if body.provider == "mock":
        v = mock_embed(body.text)
        return {"provider": "mock", "mock": True, "dimensions": len(v), "embedding": v}
    async with httpx.AsyncClient(timeout=settings.ollama_timeout_s) as c:
        try:
            r = await c.post(f"{settings.ollama_url}/api/embeddings", json={"model": settings.ollama_embed_model, "prompt": body.text})
            r.raise_for_status()
            v = r.json()["embedding"]
        except (httpx.HTTPError, KeyError, ValueError):
            raise HTTPException(status_code=502, detail="provider_unavailable")
    return {"provider": "ollama", "mock": False, "model": settings.ollama_embed_model, "dimensions": len(v), "embedding": v}
