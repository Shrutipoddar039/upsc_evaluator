from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from api._lib.ratelimit import consume
from api._lib.utils import parse_model_json, validate_image, word_count
from api.index import _normalize_result, app


def _result(marks=10):
    dimension_weights = {
        "directive_adherence": 0.15,
        "introduction": 0.10,
        "content_accuracy": 0.30,
        "multidimensionality": 0.15,
        "structure_presentation": 0.15,
        "conclusion": 0.10,
        "language_word_limit": 0.05,
    }
    return {
        "total_score": 999,
        "max_marks": marks,
        "dimension_scores": {
            key: {"score": 999, "max": marks * weight, "comment": "Comment"}
            for key, weight in dimension_weights.items()
        },
        "word_count": 0,
        "word_limit_verdict": "Within range",
        "strengths": [],
        "gaps": [],
        "missing_points": [],
        "missing_examples_or_data": [],
        "factual_flags": [],
        "line_level_suggestions": [],
        "improved_structure": {"introduction": "Intro", "body_headings": [], "conclusion": "Conclusion"},
        "model_introduction": "Intro",
        "model_conclusion": "Conclusion",
        "overall_feedback": "Feedback",
        "one_priority_to_improve": "Add evidence",
    }


def test_parse_json_and_fences():
    assert parse_model_json('```json\n{"score": 3}\n```') == {"score": 3}


def test_score_clamping_and_total_recomputation():
    result = _normalize_result(_result(), 10, 42)
    assert result.word_count == 42
    assert result.total_score == sum(item.score for item in result.dimension_scores.values())
    assert all(0 <= item.score <= item.max for item in result.dimension_scores.values())
    assert result.total_score <= 10


def test_word_count():
    assert word_count("India's state-of-the-art plan has 3 parts.") == 6


@pytest.mark.parametrize(("data", "expected"), [
    (b"\xff\xd8\xffrest", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\nrest", "image/png"),
    (b"RIFFxxxxWEBPrest", "image/webp"),
    (b"\x00\x00\x00\x18ftypheicrest", "image/heic"),
])
def test_image_magic_bytes(data, expected):
    assert validate_image(data) == expected


def test_image_magic_bytes_rejects_empty_and_unknown():
    with pytest.raises(ValueError):
        validate_image(b"")
    with pytest.raises(ValueError):
        validate_image(b"not an image")


def test_app_routes_are_public_without_login():
    client = TestClient(app, base_url="https://testserver")
    assert client.get("/api/me").json() == {"authenticated": True}
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/config").status_code == 200
    assert client.post("/api/login", json={"password": "unused"}).status_code == 404
    assert client.post("/api/logout").status_code == 404


class _Result:
    def __init__(self, value=None):
        self.value = value

    def scalar_one(self):
        return self.value


class _RateDb:
    def __init__(self):
        self.counts = {}
        self.committed = {}

    def execute(self, statement):
        if statement.is_insert:
            values = statement.compile().params
            key = (values["ip_address"], values["period"], values["window_start"])
            self.counts[key] = self.counts.get(key, 0) + values["request_count"]
            return _Result(self.counts[key])
        return _Result()

    def commit(self):
        self.committed = self.counts.copy()

    def rollback(self):
        self.counts = self.committed.copy()


def test_rate_limit_logic_for_short_and_daily_windows():
    db = _RateDb()
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert all(consume(db, "127.0.0.1", now) for _ in range(10))
    assert not consume(db, "127.0.0.1", now)

    daily_db = _RateDb()
    assert all(
        consume(daily_db, "127.0.0.2", now + timedelta(minutes=11 * index))
        for index in range(100)
    )
    assert not consume(daily_db, "127.0.0.2", now + timedelta(minutes=11 * 100))
