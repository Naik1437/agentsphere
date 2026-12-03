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


def point_id(document_id: str, ordinal: int, version: int = 1) -> str:
    return str(uuid.uuid5(NS, f"{check_id(document_id)}:{ordinal}:{version}"))  # deterministic per (doc, chunk, version) => retries are idempotent


class Vectors:
    def __init__(self, base_url: str, timeout: float = 15.0, api_key: str = ""):
        self.headers = {"api-key": api_key} if api_key else {}
        self.base, self.timeout = base_url.rstrip("/"), timeout

    async def _req(self, method: str, path: str, **kw):
        async with httpx.AsyncClient(timeout=self.timeout, headers=self.headers) as c:
            r = await c.request(method, f"{self.base}{path}", **kw)
        return r

    async def ensure(self, tenant_id: str, create: bool = True) -> bool:
        """Ensure all filtered payload fields are indexed, including existing collections.
        Qdrant Cloud strict mode rejects unindexed retrieval and update filters.
        """
        name = collection(tenant_id)
        r = await self._req("GET", f"/collections/{name}")
        if r.status_code == 404:
            if not create:
                return False
            r = await self._req("PUT", f"/collections/{name}", json={"vectors": {"size": DIM, "distance": "Cosine"}})
            if r.status_code not in (200, 409):
                r.raise_for_status()
            # Inspect the actual schema, also when a concurrent request created it.
            r = await self._req("GET", f"/collections/{name}")
        r.raise_for_status()
        indexes = r.json()["result"].get("payload_schema", {})
        for field, schema in (("tenantId", "keyword"), ("documentId", "keyword"), ("provider", "keyword"), ("index_version", "integer")):
            if field not in indexes:
                result = await self._req("PUT", f"/collections/{name}/index?wait=true", json={"field_name": field, "field_schema": schema})
                result.raise_for_status()
        return True

    async def delete_document(self, tenant_id: str, document_id: str, below_version: int | None = None, version: int | None = None):
        """Delete a document's points: all of them, only older versions (after a successful swap), or exactly one version (rollback of a partial write)."""
        name = collection(tenant_id)
        must = [{"key": "tenantId", "match": {"value": check_id(tenant_id)}}, {"key": "documentId", "match": {"value": check_id(document_id)}}]
        must_not = []
        if below_version is not None:  # everything except the freshly written version (older versions AND legacy points without a version)
            must_not.append({"key": "index_version", "match": {"value": below_version}})
        if version is not None:
            must.append({"key": "index_version", "match": {"value": version}})
        r = await self._req("POST", f"/collections/{name}/points/delete?wait=true", json={"filter": {"must": must, "must_not": must_not}})
        if r.status_code not in (200, 404):
            r.raise_for_status()

    async def upsert(self, tenant_id: str, document_id: str, provider: str, items: list[tuple[int, str, list[float]]], version: int = 1):
        pts = [{"id": point_id(document_id, o, version), "vector": v,
                "payload": {"tenantId": check_id(tenant_id), "documentId": check_id(document_id), "ordinal": o, "text": t, "provider": provider, "index_version": version}}
               for o, t, v in items]
        r = await self._req("PUT", f"/collections/{collection(tenant_id)}/points?wait=true", json={"points": pts})
        r.raise_for_status()
        return [p["id"] for p in pts]

    async def search(self, tenant_id: str, vector: list[float], k: int, provider: str, fetch: int | None = None):
        if not await self.ensure(tenant_id, create=False):
            return []
        flt = {"must": [{"key": "tenantId", "match": {"value": check_id(tenant_id)}}, {"key": "provider", "match": {"value": provider}}]}
        r = await self._req("POST", f"/collections/{collection(tenant_id)}/points/search",
                            json={"vector": vector, "limit": fetch or k * 4, "with_payload": True, "filter": flt})
        if r.status_code == 404:
            return []
        r.raise_for_status()
        best: dict[tuple, dict] = {}
        for h in r.json()["result"]:
            p = h["payload"]
            if p.get("tenantId") != tenant_id.lower():  # belt and braces: never return foreign payloads
                continue
            key = (p["documentId"], p["ordinal"])
            cand = {"documentId": p["documentId"], "ordinal": p["ordinal"], "text": p["text"], "score": h["score"], "_v": p.get("index_version", 1)}
            if key not in best or cand["_v"] > best[key]["_v"]:  # during a swap, the newest complete version wins
                best[key] = cand
        out = sorted(best.values(), key=lambda x: -x["score"])[: (fetch or k)]
        for o in out:
            o.pop("_v", None)
        return out
