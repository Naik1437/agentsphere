"""Strict-mode Qdrant Cloud compatibility: all filtering fields must have indexes."""
import asyncio

import httpx

from app.vector import Vectors, collection

TENANT = "11111111-1111-4111-8111-111111111111"


def response(status, payload=None):
    return httpx.Response(status, json=payload or {}, request=httpx.Request("GET", "https://qdrant.test"))


def test_repairs_missing_filter_indexes_on_existing_collection():
    calls = []
    vectors = Vectors("https://qdrant.test")

    async def fake_request(method, path, **kw):
        calls.append((method, path, kw))
        if method == "GET":
            return response(200, {"result": {"payload_schema": {"tenantId": {}, "documentId": {}}}})
        return response(200)

    vectors._req = fake_request
    assert asyncio.run(vectors.ensure(TENANT))
    assert [(p, k["json"]) for m, p, k in calls if m == "PUT"] == [
        (f"/collections/{collection(TENANT)}/index?wait=true", {"field_name": "provider", "field_schema": "keyword"}),
        (f"/collections/{collection(TENANT)}/index?wait=true", {"field_name": "index_version", "field_schema": "integer"}),
    ]


def test_new_collection_has_every_filter_index():
    calls = []
    vectors = Vectors("https://qdrant.test")

    async def fake_request(method, path, **kw):
        if method == "GET":
            existed = any(m == "PUT" for m, _, _ in calls)
            calls.append((method, path, kw))
            return response(200, {"result": {"payload_schema": {}}}) if existed else response(404)
        calls.append((method, path, kw))
        return response(200)

    vectors._req = fake_request
    assert asyncio.run(vectors.ensure(TENANT))
    assert [k["json"]["field_name"] for m, p, k in calls if m == "PUT" and "/index?" in p] == ["tenantId", "documentId", "provider", "index_version"]


def test_search_does_not_create_missing_collection():
    calls = []
    vectors = Vectors("https://qdrant.test")

    async def fake_request(method, path, **kw):
        calls.append(method)
        return response(404)

    vectors._req = fake_request
    assert asyncio.run(vectors.search(TENANT, [0.0] * 768, 4, "mock")) == []
    assert calls == ["GET"]
