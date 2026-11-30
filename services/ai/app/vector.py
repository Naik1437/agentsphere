"""Qdrant access (REST). One collection per tenant AND a mandatory tenantId payload filter on every query."""
import re
import uuid

import httpx

DIM = 768
UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")
NS = uuid.UUID("6f1d1c3a-0000-4000-8000-00000000a5a5")


def check_id(v: str) -> str:
    if not UUID_RE.match(v):
        raise ValueError("invalid id")
    return v.lower()


def collection(tenant_id: str) -> str:
    return "tenant_" + check_id(tenant_id).replace("-", "")


def point_id(document_id: str, ordinal: int) -> str:
    return str(uuid.uuid5(NS, f"{check_id(document_id)}:{ordinal}"))  # deterministic => re-index is idempotent


class Vectors:
    def __init__(self, base_url: str, timeout: float = 15.0):
        self.base, self.timeout = base_url.rstrip("/"), timeout

    async def _req(self, method: str, path: str, **kw):
        async with httpx.AsyncClient(timeout=self.timeout) as c:
            r = await c.request(method, f"{self.base}{path}", **kw)
        return r

    async def ensure(self, tenant_id: str):
        name = collection(tenant_id)
        r = await self._req("GET", f"/collections/{name}")
        if r.status_code == 200:
            return
        r = await self._req("PUT", f"/collections/{name}", json={"vectors": {"size": DIM, "distance": "Cosine"}})
        if r.status_code not in (200, 409):
            r.raise_for_status()
        await self._req("PUT", f"/collections/{name}/index", json={"field_name": "tenantId", "field_schema": "keyword"})
        await self._req("PUT", f"/collections/{name}/index", json={"field_name": "documentId", "field_schema": "keyword"})

    async def delete_document(self, tenant_id: str, document_id: str):
        name = collection(tenant_id)
        flt = {"must": [{"key": "tenantId", "match": {"value": check_id(tenant_id)}}, {"key": "documentId", "match": {"value": check_id(document_id)}}]}
        r = await self._req("POST", f"/collections/{name}/points/delete?wait=true", json={"filter": flt})
        if r.status_code not in (200, 404):
            r.raise_for_status()

    async def upsert(self, tenant_id: str, document_id: str, provider: str, items: list[tuple[int, str, list[float]]]):
        pts = [{"id": point_id(document_id, o), "vector": v,
                "payload": {"tenantId": check_id(tenant_id), "documentId": check_id(document_id), "ordinal": o, "text": t, "provider": provider}}
               for o, t, v in items]
        r = await self._req("PUT", f"/collections/{collection(tenant_id)}/points?wait=true", json={"points": pts})
        r.raise_for_status()
        return [p["id"] for p in pts]

    async def search(self, tenant_id: str, vector: list[float], k: int, provider: str):
        flt = {"must": [{"key": "tenantId", "match": {"value": check_id(tenant_id)}}, {"key": "provider", "match": {"value": provider}}]}
        r = await self._req("POST", f"/collections/{collection(tenant_id)}/points/search",
                            json={"vector": vector, "limit": k, "with_payload": True, "filter": flt})
        if r.status_code == 404:
            return []
        r.raise_for_status()
        out = []
        for h in r.json()["result"]:
            p = h["payload"]
            if p.get("tenantId") != tenant_id.lower():  # belt and braces: never return foreign payloads
                continue
            out.append({"documentId": p["documentId"], "ordinal": p["ordinal"], "text": p["text"], "score": h["score"]})
        return out
