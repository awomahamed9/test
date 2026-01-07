import os
import re
import time
from typing import Any, Dict, List, Optional

import boto3
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from qdrant_client import QdrantClient

APP_NAME = "rag-query"

# Dependencies in cluster (or via port-forward locally)
EMBEDDINGS_ENGINE_URL = os.getenv("EMBEDDINGS_ENGINE_URL", "http://localhost:8001")
EMBEDDINGS_ENDPOINT = os.getenv("EMBEDDINGS_ENDPOINT", "/embed")  # change if needed

QDRANT_URL = os.getenv("QDRANT_URL", "http://10.0.11.10:6333")
QDRANT_COLLECTION = os.getenv("QDRANT_COLLECTION", "faro_docs")

# S3 (optional: only needed if your Qdrant payload stores s3_key instead of text)
S3_BUCKET = os.getenv("S3_BUCKET", "")
AWS_REGION = os.getenv("AWS_REGION", "eu-central-1")
s3 = boto3.client("s3", region_name=AWS_REGION) if S3_BUCKET else None

# Optional: LLM (OpenAI-compatible). If LLM_API_KEY is empty -> retrieval-only mode.
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1")
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_MODEL = os.getenv("LLM_MODEL", "gpt-4o-mini")

app = FastAPI(title=APP_NAME)
qdrant = QdrantClient(url=QDRANT_URL)


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=2000)
    top_k: int = Field(5, ge=1, le=20)


class Source(BaseModel):
    score: float
    chunk_id: str
    document_id: Optional[str] = None
    title: Optional[str] = None
    s3_key: Optional[str] = None


class Citation(BaseModel):
    chunk_id: str
    title: Optional[str] = None
    document_id: Optional[str] = None
    s3_key: Optional[str] = None
    score: float


class QueryResponse(BaseModel):
    answer: str
    citations: List[Citation]
    sources: List[Source]
    timings_ms: Dict[str, int]


@app.get("/health")
def health():
    return {"status": "ok", "service": APP_NAME}


def parse_cited_chunk_ids(answer_text: str) -> List[str]:
    """
    Expects an answer containing:
      Citations: id1,id2,id3
    Returns list of ids as strings.
    """
    m = re.search(r"Citations:\s*(.+)", answer_text, flags=re.IGNORECASE)
    if not m:
        return []
    raw = m.group(1).strip()
    # allow "12, 34" or "12 34"
    raw = raw.replace(" ", "")
    parts = [p for p in raw.split(",") if p]
    return parts


async def get_query_embedding(question: str) -> List[float]:
    """
    Assumes embeddings-engine exposes:
      POST { "text": "..." } -> { "embedding": [...] }
    """
    url = EMBEDDINGS_ENGINE_URL.rstrip("/") + EMBEDDINGS_ENDPOINT
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(url, json={"text": question})
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Embedding service error: {r.text}")
    data = r.json()
    emb = data.get("embedding")
    if not isinstance(emb, list) or not emb:
        raise HTTPException(status_code=502, detail="Embedding service returned no embedding")
    return emb


def fetch_text_from_s3(s3_key: str) -> str:
    if not s3 or not S3_BUCKET:
        raise HTTPException(status_code=500, detail="S3 not configured (S3_BUCKET missing)")
    try:
        obj = s3.get_object(Bucket=S3_BUCKET, Key=s3_key)
        return obj["Body"].read().decode("utf-8", errors="replace")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch chunk from S3: {e}")


async def call_llm(question: str, context: str) -> str:
    # Retrieval-only mode
    if not LLM_API_KEY:
        return (
            "Antwoord: LLM_API_KEY niet gezet. Retrieval werkte wel; hieronder een context preview.\n\n"
            f"{context[:1000]}\n\n"
            "Citations: "
        )

    headers = {"Authorization": f"Bearer {LLM_API_KEY}", "Content-Type": "application/json"}

    messages = [
        {
            "role": "system",
            "content": (
                "Je bent een RAG assistant. Je mag ALLEEN de gegeven context gebruiken. "
                "Als het antwoord niet in de context staat, zeg: "
                "'Ik heb niet genoeg informatie in de gegeven documenten.' "
                "Je MOET altijd een 'Citations:' regel outputten met de gebruikte chunk_ids."
            ),
        },
        {
            "role": "user",
            "content": (
                "Gebruik de SOURCES in de context om te antwoorden.\n\n"
                "FORMAT (verplicht):\n"
                "Antwoord: <jouw antwoord>\n"
                "Citations: <comma-separated chunk_id lijst, bv: 12,45,88>\n\n"
                f"CONTEXT:\n{context}\n\n"
                f"QUESTION:\n{question}\n"
            ),
        },
    ]

    body = {"model": LLM_MODEL, "messages": messages, "temperature": 0.2}

    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(f"{LLM_BASE_URL.rstrip('/')}/chat/completions", json=body, headers=headers)

    if r.status_code != 200:
        raise HTTPException(status_code=502, detail=f"LLM error: {r.text}")

    data = r.json()
    try:
        return data["choices"][0]["message"]["content"]
    except Exception:
        raise HTTPException(status_code=502, detail="LLM returned unexpected response")


@app.post("/query", response_model=QueryResponse)
async def query(req: QueryRequest):
    t0 = time.time()

    # 1) Embed question
    t_embed0 = time.time()
    emb = await get_query_embedding(req.question)
    t_embed1 = time.time()

    # 2) Search Qdrant
    t_search0 = time.time()
    hits = qdrant.search(
        collection_name=QDRANT_COLLECTION,
        query_vector=emb,
        limit=req.top_k,
        with_payload=True,
        with_vectors=False,
    )
    t_search1 = time.time()

    if not hits:
        return QueryResponse(
            answer="Antwoord: Geen relevante chunks gevonden.\nCitations: ",
            citations=[],
            sources=[],
            timings_ms={
                "embed": int((t_embed1 - t_embed0) * 1000),
                "search": int((t_search1 - t_search0) * 1000),
                "llm": 0,
                "total": int((time.time() - t0) * 1000),
            },
        )

    # 3) Build context + collect sources
    contexts: List[str] = []
    sources: List[Source] = []

    for h in hits:
        payload: Dict[str, Any] = h.payload or {}
        chunk_id = str(h.id)
        score = float(h.score)

        # try to find text in payload; else fallback to S3
        text = payload.get("text") or payload.get("chunk_text")
        s3_key = payload.get("s3_key") or payload.get("s3Key") or payload.get("key")

        if not text and s3_key:
            text = fetch_text_from_s3(str(s3_key))

        title = payload.get("title")
        document_id = payload.get("document_id") or payload.get("doc_id")

        src = Source(
            score=score,
            chunk_id=chunk_id,
            document_id=document_id,
            title=title,
            s3_key=str(s3_key) if s3_key else None,
        )
        sources.append(src)

        # Put a SOURCE header so the model can cite reliably
        if text:
            source_header = (
                f"SOURCE chunk_id={chunk_id} score={score:.4f} "
                f"title={title} doc_id={document_id} s3_key={s3_key}"
            )
            contexts.append(source_header + "\n" + text)

    context_block = "\n\n---\n\n".join(contexts)[:12000]

    # 4) Generate answer
    t_llm0 = time.time()
    answer = await call_llm(req.question, context_block)
    t_llm1 = time.time()

    # 5) Build citations list from model output; fallback if empty
    cited_ids = set(parse_cited_chunk_ids(answer))
    id_to_source = {s.chunk_id: s for s in sources}

    citations: List[Citation] = []
    for cid in cited_ids:
        s = id_to_source.get(cid)
        if s:
            citations.append(
                Citation(
                    chunk_id=s.chunk_id,
                    title=s.title,
                    document_id=s.document_id,
                    s3_key=s.s3_key,
                    score=s.score,
                )
            )

    if not citations and sources:
        # safe fallback: cite top-2 retrieval results
        for s in sources[:2]:
            citations.append(
                Citation(
                    chunk_id=s.chunk_id,
                    title=s.title,
                    document_id=s.document_id,
                    s3_key=s.s3_key,
                    score=s.score,
                )
            )

    return QueryResponse(
        answer=answer,
        citations=citations,
        sources=sources,
        timings_ms={
            "embed": int((t_embed1 - t_embed0) * 1000),
            "search": int((t_search1 - t_search0) * 1000),
            "llm": int((t_llm1 - t_llm0) * 1000),
            "total": int((time.time() - t0) * 1000),
        },
    )
