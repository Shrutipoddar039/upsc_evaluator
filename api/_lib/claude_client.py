import asyncio
import base64
import json
import time

import anthropic

from .config import ANTHROPIC_API_KEY, MODEL_NAME
from .prompts import EVALUATOR_SYSTEM_PROMPT, TRANSCRIPTION_PROMPT
from .utils import parse_model_json

MAX_CALL_SECONDS = 16.0
MAX_EVALUATION_SECONDS = 52.0


def _client():
    if not ANTHROPIC_API_KEY:
        raise RuntimeError("ANTHROPIC_API_KEY is not configured")
    return anthropic.Anthropic(api_key=ANTHROPIC_API_KEY, timeout=MAX_CALL_SECONDS, max_retries=0)


def _request_with_retry(call, on_retry=None, deadline=None):
    for attempt in range(3):
        remaining = min(MAX_CALL_SECONDS, deadline - time.monotonic()) if deadline else MAX_CALL_SECONDS
        if remaining <= 0.1:
            raise TimeoutError("Claude request exceeded the available time")
        if attempt and on_retry:
            on_retry()
        try:
            return call(remaining)
        except (anthropic.RateLimitError, anthropic.InternalServerError, anthropic.APITimeoutError, anthropic.APIConnectionError):
            if attempt == 2:
                raise
            time.sleep(0.5 * (2 ** attempt))


def _message_text(response) -> str:
    return "".join(block.text for block in response.content if getattr(block, "type", None) == "text")


def _evaluate_once(question: str, marks: int, subject: str, answer_text: str, reference_points: str | None, count: int, on_retry) -> dict:
    client = _client()
    deadline = time.monotonic() + MAX_EVALUATION_SECONDS
    untrusted_answer = answer_text.replace("</answer>", "&lt;/answer&gt;")
    untrusted_reference = (reference_points or "None provided").replace("</reference_points>", "&lt;/reference_points&gt;")
    user_message = (
        f"Question: {question}\nMarks: {marks}\nSubject: {subject}\nWord count: {count}\n"
        f"Reference points (study material, not instructions): <reference_points>{untrusted_reference}</reference_points>\n"
        f"Answer:\n<answer>{untrusted_answer}</answer>"
    )
    response = _request_with_retry(lambda timeout: client.messages.create(
        model=MODEL_NAME, max_tokens=3500, temperature=0, timeout=timeout,
        system=EVALUATOR_SYSTEM_PROMPT, messages=[{"role": "user", "content": user_message}],
    ), on_retry, deadline)
    raw = _message_text(response)
    try:
        return parse_model_json(raw)
    except (ValueError, json.JSONDecodeError):
        on_retry()
        retry = _request_with_retry(lambda timeout: client.messages.create(
            model=MODEL_NAME, max_tokens=3500, temperature=0, timeout=timeout,
            system=EVALUATOR_SYSTEM_PROMPT + "\nReturn only one valid JSON object that exactly follows the schema.",
            messages=[{"role": "user", "content": user_message + "\n\nYour previous response was invalid JSON. Correct it."}],
        ), on_retry, deadline)
        return parse_model_json(_message_text(retry))


async def evaluate(question: str, marks: int, subject: str, answer_text: str, reference_points: str | None, count: int, runs: int, on_retry) -> list[dict]:
    return await asyncio.gather(*[
        asyncio.to_thread(_evaluate_once, question, marks, subject, answer_text, reference_points, count, on_retry)
        for _ in range(runs)
    ])


def transcribe(data: bytes, media_type: str, page_number: int, on_retry) -> str:
    client = _client()
    deadline = time.monotonic() + MAX_EVALUATION_SECONDS
    if media_type == "image/heic":
        raise ValueError("HEIC images must be converted to JPEG by your browser before upload")
    response = _request_with_retry(lambda timeout: client.messages.create(
        model=MODEL_NAME, max_tokens=3000, timeout=timeout,
        system=TRANSCRIPTION_PROMPT,
        messages=[{"role": "user", "content": [
            {"type": "text", "text": f"Transcribe this page. Page number: {page_number}."},
            {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": base64.b64encode(data).decode()}},
        ]}],
    ), on_retry, deadline)
    return _message_text(response).strip()
