import asyncio
import math
import os
import threading
import uuid
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.formparsers import MultiPartParser

from ._lib import db as database
from ._lib.claude_client import evaluate as claude_evaluate, transcribe as claude_transcribe
from ._lib.config import MAX_IMAGES
from ._lib.models import Evaluation
from ._lib.ratelimit import consume
from ._lib.utils import validate_image, word_count

app = FastAPI(title="UPSC Answer Evaluator", docs_url=None, redoc_url=None)
MAX_REQUEST_BODY = int(4.5 * 1024 * 1024)
MultiPartParser.spool_max_size = 5 * 1024 * 1024
if not os.getenv("VERCEL"):
    from fastapi.middleware.cors import CORSMiddleware
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    _frontend_dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
    if not (_frontend_dist / "index.html").is_file() or not (_frontend_dist / "assets").is_dir():
        raise RuntimeError("The built frontend is missing from the Vercel function")
    app.mount("/assets", StaticFiles(directory=_frontend_dist / "assets"), name="frontend-assets")


@app.middleware("http")
async def limit_request_body(request: Request, call_next):
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_REQUEST_BODY:
                return JSONResponse(status_code=413, content={
                    "error": "Request is too large",
                    "detail": "Keep the request under 4.5 MB and upload handwritten pages one at a time.",
                })
        except ValueError:
            return JSONResponse(status_code=400, content={"error": "Invalid request", "detail": "Invalid content length"})
    return await call_next(request)
_db_initialized = False
_db_lock = threading.Lock()
DIMENSIONS = {
    "directive_adherence": 0.15,
    "introduction": 0.10,
    "content_accuracy": 0.30,
    "multidimensionality": 0.15,
    "structure_presentation": 0.15,
    "conclusion": 0.10,
    "language_word_limit": 0.05,
}
SUBJECTS = {"GS1", "GS2", "GS3", "GS4", "Essay", "Optional"}


class EvaluationRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    question: str = Field(min_length=5, max_length=5000)
    marks: Literal[10, 15, 20]
    subject: str
    answer_text: str = Field(min_length=1, max_length=30000)
    reference_points: str | None = Field(default=None, max_length=10000)
    source: Literal["typed", "handwritten"]
    runs: int = Field(default=1, ge=1, le=3)

class DimensionResult(BaseModel):
    score: float
    max: float
    comment: str


class FactualFlag(BaseModel):
    snippet: str
    issue: str


class Suggestion(BaseModel):
    snippet: str
    suggestion: str


class ImprovedStructure(BaseModel):
    introduction: str
    body_headings: list[str]
    conclusion: str


class EvaluationResult(BaseModel):
    total_score: float
    max_marks: float
    dimension_scores: dict[str, DimensionResult]
    word_count: int
    word_limit_verdict: str
    strengths: list[str]
    gaps: list[str]
    missing_points: list[str]
    missing_examples_or_data: list[str]
    factual_flags: list[FactualFlag]
    line_level_suggestions: list[Suggestion]
    improved_structure: ImprovedStructure
    model_introduction: str
    model_conclusion: str
    overall_feedback: str
    one_priority_to_improve: str


def _client_ip(request: Request) -> str:
    address = request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")
    return address[:64]


def _ensure_database() -> None:
    global _db_initialized
    if not _db_initialized:
        with _db_lock:
            if not _db_initialized:
                try:
                    database.initialize_database()
                except Exception as exc:
                    raise HTTPException(status_code=503, detail="The database is temporarily unavailable") from exc
                _db_initialized = True


def get_db():
    _ensure_database()
    yield from database.get_db()


def _limit_claude_calls(request: Request, db: Session, amount: int = 1) -> None:
    try:
        allowed = consume(db, _client_ip(request), amount=amount)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Usage limits could not be checked; please try again shortly") from exc
    if not allowed:
        raise HTTPException(status_code=429, detail="You've reached the usage limit. Please try again later.")


class RateLimitExceeded(Exception):
    pass


class RateLimitUnavailable(Exception):
    pass


def _retry_rate_limit(ip_address: str):
    def check():
        try:
            if database.SessionLocal is None:
                raise RuntimeError("Database is not configured")
            with database.SessionLocal() as session:
                if not consume(session, ip_address):
                    raise RateLimitExceeded()
        except RateLimitExceeded:
            raise
        except Exception as exc:
            raise RateLimitUnavailable() from exc
    return check


def _normalize_result(result: dict, marks: int, count: int) -> EvaluationResult:
    result["max_marks"] = marks
    dimensions = result.get("dimension_scores")
    if not isinstance(dimensions, dict):
        raise ValueError("Missing dimension scores")
    score_sum = 0.0
    normalized = {}
    for name, weight in DIMENSIONS.items():
        item = dimensions.get(name)
        if not isinstance(item, dict):
            raise ValueError(f"Missing score for {name}")
        maximum = marks * weight
        try:
            score = float(item["score"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"Invalid score for {name}") from exc
        if not math.isfinite(score):
            raise ValueError(f"Invalid score for {name}")
        score = round(max(0.0, min(maximum, score)) * 2) / 2
        normalized[name] = {"score": score, "max": maximum, "comment": str(item.get("comment", ""))}
        score_sum += score
    result["dimension_scores"] = normalized
    result["total_score"] = score_sum
    result["word_count"] = count
    return EvaluationResult.model_validate(result)


def _mean_results(results: list[dict], marks: int, count: int) -> EvaluationResult:
    first = results[0].copy()
    first["dimension_scores"] = first.get("dimension_scores", {}).copy()
    for name in DIMENSIONS:
        scores = []
        for result in results:
            item = result.get("dimension_scores", {}).get(name)
            if not isinstance(item, dict) or "score" not in item:
                raise ValueError(f"Missing score for {name}")
            scores.append(float(item["score"]))
        first["dimension_scores"][name] = {
            **first["dimension_scores"][name],
            "score": round((sum(scores) / len(scores)) * 2) / 2,
        }
    return _normalize_result(first, marks, count)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError):
    errors = [{key: value for key, value in error.items() if key not in {"input", "ctx"}} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"error": "Invalid request", "detail": errors})


@app.exception_handler(HTTPException)
async def http_error_handler(_: Request, exc: HTTPException):
    detail = exc.detail
    return JSONResponse(status_code=exc.status_code, content={
        "error": detail if isinstance(detail, str) else "Request failed",
        "detail": detail,
    }, headers=exc.headers)


@app.exception_handler(Exception)
async def unexpected_error_handler(_: Request, __: Exception):
    return JSONResponse(status_code=500, content={"error": "The request could not be completed", "detail": "Please try again shortly"})


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/me")
def me():
    return {"authenticated": True}


@app.get("/api/config")
def app_config():
    return {"max_images": MAX_IMAGES}


@app.post("/api/transcribe")
async def transcribe(
    request: Request,
    image: UploadFile = File(...),
    page_number: int = Form(..., ge=1, le=MAX_IMAGES),
    db: Session = Depends(get_db),
):
    if page_number > MAX_IMAGES:
        raise HTTPException(status_code=422, detail=f"Page number cannot exceed {MAX_IMAGES}")
    data = await image.read(4 * 1024 * 1024 + 1)
    if len(data) > 4 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Each image must be smaller than 4 MB")
    try:
        media_type = validate_image(data)
    except ValueError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc
    _limit_claude_calls(request, db)
    try:
        transcript = await asyncio.to_thread(claude_transcribe, data, media_type, page_number, _retry_rate_limit(_client_ip(request)))
    except RateLimitExceeded as exc:
        raise HTTPException(status_code=429, detail="You've reached the usage limit. Please try again later.") from exc
    except RateLimitUnavailable as exc:
        raise HTTPException(status_code=503, detail="Usage limits could not be checked; please try again shortly") from exc
    except ValueError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Transcription is temporarily unavailable. Please retry this page.") from exc
    return {"page_number": page_number, "transcript": transcript}


@app.post("/api/evaluate")
async def create_evaluation(payload: EvaluationRequest, request: Request, db: Session = Depends(get_db)):
    if payload.subject not in SUBJECTS:
        raise HTTPException(status_code=422, detail="Choose a valid subject")
    count = word_count(payload.answer_text)
    _limit_claude_calls(request, db, amount=payload.runs)
    try:
        results = await claude_evaluate(
            payload.question, payload.marks, payload.subject, payload.answer_text,
            payload.reference_points, count, payload.runs, _retry_rate_limit(_client_ip(request)),
        )
        result = _mean_results(results, payload.marks, count)
    except RateLimitExceeded as exc:
        raise HTTPException(status_code=429, detail="You've reached the usage limit. Please try again later.") from exc
    except RateLimitUnavailable as exc:
        raise HTTPException(status_code=503, detail="Usage limits could not be checked; please try again shortly") from exc
    except (ValidationError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="The evaluation response could not be validated. Please try again.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Evaluation is temporarily unavailable. Please try again.") from exc
    row = Evaluation(
        subject=payload.subject, marks=payload.marks, question=payload.question,
        answer_text=payload.answer_text, source=payload.source,
        reference_points=payload.reference_points, result_json=result.model_dump(),
        total_score=result.total_score,
    )
    try:
        db.add(row)
        db.commit()
        db.refresh(row)
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail="Your evaluation was generated but could not be saved. Please try again.") from exc
    return {"id": str(row.id), **result.model_dump()}


@app.get("/api/evaluations")
def list_evaluations(
    subject: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    query = select(Evaluation)
    if subject:
        if subject not in SUBJECTS:
            raise HTTPException(status_code=422, detail="Choose a valid subject")
        query = query.where(Evaluation.subject == subject)
    rows = db.scalars(query.order_by(Evaluation.created_at.desc()).offset(offset).limit(limit)).all()
    return {"items": [{
        "id": str(row.id), "created_at": row.created_at.isoformat(), "subject": row.subject,
        "marks": row.marks, "question": row.question, "total_score": row.total_score,
        "result": row.result_json,
    } for row in rows]}


@app.get("/api/evaluations/{evaluation_id}")
def get_evaluation(evaluation_id: uuid.UUID, db: Session = Depends(get_db)):
    row = db.get(Evaluation, evaluation_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Evaluation not found")
    return {
        "id": str(row.id), "created_at": row.created_at.isoformat(), "subject": row.subject,
        "marks": row.marks, "question": row.question, "answer_text": row.answer_text,
        "source": row.source, "reference_points": row.reference_points,
        **row.result_json,
    }


@app.delete("/api/evaluations/{evaluation_id}")
def delete_evaluation(evaluation_id: uuid.UUID, db: Session = Depends(get_db)):
    row = db.get(Evaluation, evaluation_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Evaluation not found")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/stats")
def stats(db: Session = Depends(get_db)):
    rows = db.execute(select(
        Evaluation.subject, Evaluation.marks, Evaluation.created_at,
        Evaluation.result_json, Evaluation.total_score,
    ).order_by(Evaluation.created_at.asc())).all()
    dimensions = list(DIMENSIONS)
    names = {
        "directive_adherence": "Directive adherence", "introduction": "Introduction",
        "content_accuracy": "Content accuracy", "multidimensionality": "Multidimensionality",
        "structure_presentation": "Structure & presentation", "conclusion": "Conclusion",
        "language_word_limit": "Language & word limit",
    }
    dimension_totals = {name: [0.0, 0.0] for name in dimensions}
    subject_scores = {}
    score_timeline = []
    all_scores = []
    for row in rows:
        result = row.result_json
        for name in dimensions:
            item = result.get("dimension_scores", {}).get(name, {})
            maximum = float(item.get("max", row.marks * DIMENSIONS[name]))
            if maximum:
                dimension_totals[name][0] += float(item.get("score", 0)) / maximum * 100
                dimension_totals[name][1] += 1
        score_percent = row.total_score / row.marks * 100
        subject_scores.setdefault(row.subject, []).append(score_percent)
        all_scores.append(score_percent)
        score_timeline.append({
            "date": row.created_at.isoformat(), "subject": row.subject,
            "score_percent": round(score_percent, 1),
        })
    weakest = sorted(
        ({"dimension": names[name], "key": name, "average_percent": round(total / count, 1)}
         for name, (total, count) in dimension_totals.items() if count),
        key=lambda item: item["average_percent"],
    )[:3]
    return {
        "total_evaluations": len(rows),
        "average_score_percent": round(sum(all_scores) / len(all_scores), 1) if all_scores else None,
        "average_by_subject": [{"subject": subject, "average_percent": round(sum(values) / len(values), 1)}
                               for subject, values in subject_scores.items()],
        "average_by_dimension": [{"dimension": names[name], "key": name,
                                  "average_percent": round(total / count, 1)}
                                 for name, (total, count) in dimension_totals.items() if count],
        "scores_over_time": score_timeline,
        "weakest_dimensions": weakest,
    }


if os.getenv("VERCEL"):
    @app.get("/", include_in_schema=False)
    def serve_frontend():
        return FileResponse(_frontend_dist / "index.html", headers={"Cache-Control": "no-store"})

    @app.get("/{path:path}", include_in_schema=False)
    def serve_frontend_route(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        return FileResponse(_frontend_dist / "index.html", headers={"Cache-Control": "no-store"})
