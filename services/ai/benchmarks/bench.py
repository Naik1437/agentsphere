"""Measured benchmarks (A05 pipeline correctness/performance, A06 gateway latency). Run from services/ai:
   AI_SERVICE_TOKEN=... python benchmarks/bench.py  > ../../evidence/phase2/benchmarks.json
Extraction/chunking runs in-process; embedding/generation hit the running gateway on localhost:8009 (real Ollama)."""
import io
import json
import os
import statistics
import sys
import time

import httpx

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tests"))
os.environ.setdefault("AI_SERVICE_TOKEN", "bench-token-0123456789")
from docx import Document  # noqa: E402

from app import extract  # noqa: E402
from test_pipeline import make_pdf  # noqa: E402
from signing import sign  # noqa: E402

WORDS = ("refund policy shipping warranty support invoice account tenant agent vector retrieval " * 12).split()


def corpus(n_words: int) -> str:
    return " ".join(f"{WORDS[i % len(WORDS)]}{i % 97}" for i in range(n_words))


def timeit(fn, n=5):
    ts = []
    for _ in range(n):
        t = time.perf_counter()
        out = fn()
        ts.append((time.perf_counter() - t) * 1000)
    return out, {"median_ms": round(statistics.median(ts), 2), "min_ms": round(min(ts), 2), "max_ms": round(max(ts), 2), "runs": n}


def extraction():
    res = {}
    text = corpus(150_000)  # ~1.2 MB
    txt = text.encode()
    out, st = timeit(lambda: extract.extract_text("a.txt", txt))
    res["txt_1.2MB"] = {**st, "mb_per_s": round(len(txt) / 1e6 / (st["median_ms"] / 1000), 1), "chars": len(out[0])}
    d = Document()
    for i in range(0, 3000, 30):
        d.add_paragraph(" ".join(text.split()[i:i + 30]))
    b = io.BytesIO(); d.save(b)
    out, st = timeit(lambda: extract.extract_text("a.docx", b.getvalue()))
    res["docx_3000_words_ish"] = {**st, "bytes": len(b.getvalue()), "chars": len(out[0])}
    pdf = make_pdf("Refunds take five days and shipping takes two days")
    out, st = timeit(lambda: extract.extract_text("a.pdf", pdf))
    res["pdf_1_page"] = {**st, "text": out[0]}
    return res, text


def chunking(text):
    words = set(text.split())
    out, st = timeit(lambda: extract.chunk_text(text, 800, 100))
    covered = set(" ".join(out).split())
    sizes = [len(c) for c in out]
    return {**st, "chunks": len(out), "max_chunk_chars": max(sizes), "mean_chunk_chars": round(statistics.mean(sizes)),
            "word_coverage": round(len(words & covered) / len(words), 4), "deterministic": out == extract.chunk_text(text, 800, 100)}


class SignedHttp(httpx.Client):
    """Signs internal requests (HMAC over method/path/ts/nonce/body) when the sentinel header is present."""
    def request(self, method, url, **kw):
        headers = dict(kw.pop("headers", None) or {})
        if headers.pop("x-sign-me", None):
            body = b""
            if "json" in kw:
                import json as _j
                body = _j.dumps(kw.pop("json"), separators=(",", ":")).encode(); kw["content"] = body; headers["content-type"] = "application/json"
            from urllib.parse import urlparse
            headers.update(sign(method, urlparse(str(url)).path, body))
        return super().request(method, url, headers=headers, **kw)


def gateway():
    H = {"x-sign-me": "1"}
    base = os.environ.get("AI_URL", "http://localhost:8009")
    res = {}
    with SignedHttp(timeout=120) as c:
        c.post(f"{base}/v1/generate", json={"prompt": "warm", "max_tokens": 4}, headers=H)  # warm model load
        ts, usage = [], None
        for _ in range(5):
            t = time.perf_counter()
            r = c.post(f"{base}/v1/generate", json={"prompt": "Reply with the single word: ready", "max_tokens": 8, "allow_fallback": False}, headers=H).json()
            ts.append((time.perf_counter() - t) * 1000)
            usage = r["usage"]
        res["generate_ollama_qwen2.5:1.5b"] = {"median_ms": round(statistics.median(ts), 1), "min_ms": round(min(ts), 1), "max_ms": round(max(ts), 1), "usage_source": usage["source"], "sample_usage": usage}
        ts = []
        for _ in range(5):
            t = time.perf_counter()
            c.post(f"{base}/v1/generate", json={"prompt": "Reply with the single word: ready", "provider": "mock"}, headers=H)
            ts.append((time.perf_counter() - t) * 1000)
        res["generate_mock"] = {"median_ms": round(statistics.median(ts), 1), "usage_source": "estimate"}
        t0 = time.perf_counter(); first = None
        stream_body = json.dumps({"prompt": "Count to five.", "max_tokens": 32, "allow_fallback": False}, separators=(",", ":")).encode()
        with c.stream("POST", f"{base}/v1/generate/stream", content=stream_body, headers={"content-type": "application/json", **sign("POST", "/v1/generate/stream", stream_body)}) as s:  # stream() bypasses SignedHttp.request, so sign explicitly
            n = 0
            for line in s.iter_lines():
                if line.startswith("data:") and '"token"' in line:
                    n += 1
                    if first is None:
                        first = (time.perf_counter() - t0) * 1000
        res["stream_ollama"] = {"time_to_first_token_ms": round(first or -1, 1), "total_ms": round((time.perf_counter() - t0) * 1000, 1), "token_frames": n}
        # embeddings: single and batched via ingest-like calls
        ts = []
        for _ in range(5):
            t = time.perf_counter()
            e = c.post(f"{base}/v1/embed", json={"text": "How long do refunds take?"}, headers=H).json()
            ts.append((time.perf_counter() - t) * 1000)
        res["embed_ollama_nomic"] = {"median_ms": round(statistics.median(ts), 1), "dimensions": e["dimensions"]}
        # outage behaviour: unreachable ollama URL is exercised in pytest; here measure fallback-labelled response shape
        r = c.post(f"{base}/v1/generate", json={"prompt": "x", "provider": "mock"}, headers=H).json()
        res["mock_label"] = {"mock": r["mock"], "model": r["model"]}
    return res


if __name__ == "__main__":
    ex, text = extraction()
    out = {"extraction": ex, "chunking": chunking(text)}
    try:
        out["gateway"] = gateway()
    except Exception as e:  # report honestly instead of fabricating
        out["gateway"] = {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps(out, indent=1))
