import httpx

from app.config import settings


class Vectors:
    def __init__(self, model):
        self.model = model
        headers = (
            {"api-key": settings.qdrant_key.get_secret_value()}
            if settings.qdrant_key
            else {}
        )
        self.client = httpx.Client(
            base_url=str(settings.qdrant_url),
            headers=headers,
            timeout=5,
            trust_env=False,
        )
        self.path = "/collections/" + settings.collection_prefix + "_" + model.identity

    def ensure(self):
        info = self.client.get(self.path)
        if info.status_code == 404:
            creation = self.client.put(
                self.path,
                json={"vectors": {"size": self.model.dimension, "distance": "Cosine"}},
            )
            if creation.status_code != 409:
                creation.raise_for_status()
            info = self.client.get(self.path)
        result = info.raise_for_status().json()["result"]
        vector = result["config"]["params"]["vectors"]
        if (
            vector["size"] != self.model.dimension
            or vector["distance"] != "Cosine"
            or result["status"] == "red"
        ):
            raise RuntimeError()
        for field in [
            "workspaceId",
            "projectId",
            "environmentId",
            "versionId",
            "documentId",
            "model",
        ]:
            if field not in result["payload_schema"]:
                self.client.put(
                    self.path + "/index?wait=true",
                    json={"field_name": field, "field_schema": "keyword"},
                ).raise_for_status()

    @staticmethod
    def filters(scope):
        return [
            {"key": k, "match": {"value": str(v) if v else "*"}}
            for k, v in scope.items()
        ]

    def upsert(self, scope, chunks, embeddings):
        payload = {k: str(v) if v else "*" for k, v in scope.items()}
        points = [
            {
                "id": c["id"],
                "vector": v,
                "payload": {
                    **payload,
                    "model": self.model.identity,
                    "chunkId": c["id"],
                },
            }
            for c, v in zip(chunks, embeddings, strict=True)
        ]
        self.client.put(
            self.path + "/points?wait=true", json={"points": points}
        ).raise_for_status()

    def remove(self, scope, model):
        path = (
            self.path
            if model is None
            else "/collections/" + settings.collection_prefix + "_" + model
        )
        if path != self.path and self.client.get(path).status_code == 404:
            return
        self.client.post(
            path + "/points/delete?wait=true",
            json={"filter": {"must": self.filters(scope)}},
        ).raise_for_status()

    def search(self, q):
        must = self.filters(
            {"workspaceId": q.workspaceId, "model": self.model.identity}
        )
        for key in ["projectId", "environmentId"]:
            value = getattr(q, key)
            must.append(
                {"key": key, "match": {"any": ["*", str(value)] if value else ["*"]}}
            )
        must.append({"key": "versionId", "match": {"any": list(map(str, q.versions))}})
        data = {
            "query": self.model.embed([q.query])[0],
            "filter": {"must": must},
            "limit": q.limit,
            "score_threshold": q.threshold,
            "with_payload": True,
        }
        points = (
            self.client.post(self.path + "/points/query", json=data)
            .raise_for_status()
            .json()["result"]["points"]
        )
        return [
            {
                "id": p["id"],
                "versionId": p["payload"]["versionId"],
                "documentId": p["payload"]["documentId"],
                "score": p["score"],
            }
            for p in points
        ]
