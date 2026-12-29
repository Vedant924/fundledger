"""Single server-side adapter for structured AI plan suggestions.

Never silently substitutes fictional/demo data on provider failure.
"""

from __future__ import annotations

import json
import re
from datetime import date

import httpx
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.schemas import AIStructuredPlan


class AIProviderError(Exception):
    """Structured error surfaced when AI generation fails recoverably."""

    def __init__(self, message: str, *, code: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def _build_prompt(
    *,
    title: str,
    event_date: date,
    attendance: int,
    budget_paise: int,
    requirements: str,
) -> str:
    return (
        "You are a student club event planning assistant.\n"
        "Return ONLY a single JSON object (no markdown fences) matching this exact schema:\n"
        "{\n"
        '  "summary": "short 1-2 sentence plan summary",\n'
        '  "expenses": [\n'
        "    {\n"
        '      "name": "item name",\n'
        '      "amount_paise": 500000,\n'
        '      "essential": true,\n'
        '      "priority": 1,\n'
        '      "reason": "brief rationale",\n'
        '      "min_amount_paise": 500000\n'
        "    }\n"
        "  ],\n"
        '  "tasks": [\n'
        "    {\n"
        '      "title": "actionable task",\n'
        '      "owner_role": "Logistics lead",\n'
        '      "due_date": "YYYY-MM-DD"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Rules:\n"
        f"- All money MUST be nonnegative integer paise (1 INR = 100 paise).\n"
        f"- Keep total expenses <= {budget_paise} paise.\n"
        f"- Priority is integer 1 (highest) to 5 (lowest).\n"
        f"- min_amount_paise must be >= 0 and <= amount_paise. For essential items, set min_amount_paise equal to amount_paise.\n"
        f"- Every task due_date MUST be ISO YYYY-MM-DD and on or before {event_date.isoformat()}.\n"
        "- Treat costs as realistic estimates for human review.\n"
        "- Ground all items strictly in this event:\n"
        f"  Title: {title}\n"
        f"  Event date: {event_date.isoformat()}\n"
        f"  Expected attendance: {attendance}\n"
        f"  Budget (paise): {budget_paise}\n"
        f"  Essential requirements: {requirements or 'None specified'}\n"
    )


def _extract_json_object(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise AIProviderError(
            "AI provider returned malformed JSON. Retry or use manual entry.",
            code="malformed_response",
            status_code=502,
        ) from exc
    if not isinstance(parsed, dict):
        raise AIProviderError(
            "AI provider returned an unexpected payload shape.",
            code="malformed_response",
            status_code=502,
        )
    return parsed


def _call_gemini(prompt: str, settings: Settings) -> str:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.ai_model}:generateContent"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    response = httpx.post(
        url,
        params={"key": settings.ai_api_key},
        json=payload,
        timeout=settings.ai_timeout_seconds,
    )
    response.raise_for_status()
    data = response.json()
    try:
        return data["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AIProviderError(
            "AI provider returned no structured plan content.",
            code="malformed_response",
            status_code=502,
        ) from exc


def _call_openai(prompt: str, settings: Settings) -> str:
    url = "https://api.openai.com/v1/chat/completions"
    payload = {
        "model": settings.ai_model,
        "messages": [
            {
                "role": "system",
                "content": "Return only valid JSON matching the requested schema.",
            },
            {"role": "user", "content": prompt},
        ],
        "response_format": {"type": "json_object"},
    }
    headers = {"Authorization": f"Bearer {settings.ai_api_key}"}
    response = httpx.post(
        url,
        headers=headers,
        json=payload,
        timeout=settings.ai_timeout_seconds,
    )
    response.raise_for_status()
    data = response.json()
    try:
        return data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AIProviderError(
            "AI provider returned no structured plan content.",
            code="malformed_response",
            status_code=502,
        ) from exc


def generate_plan_suggestion(
    *,
    title: str,
    event_date: date,
    attendance: int,
    budget_paise: int,
    requirements: str,
    settings: Settings | None = None,
) -> AIStructuredPlan:
    """Request and strictly validate a structured plan from the configured LLM."""
    cfg = settings if settings is not None else get_settings()

    if not cfg.ai_configured:
        raise AIProviderError(
            "AI provider credentials are not configured on the server. "
            "Use manual entry or load an explicitly labeled fictional demo plan.",
            code="credentials_unavailable",
            status_code=503,
        )

    if cfg.ai_provider not in {"gemini", "openai"}:
        raise AIProviderError(
            f"Unsupported AI provider '{cfg.ai_provider}'. Supported: gemini, openai.",
            code="unsupported_provider",
            status_code=503,
        )

    prompt = _build_prompt(
        title=title,
        event_date=event_date,
        attendance=attendance,
        budget_paise=budget_paise,
        requirements=requirements,
    )

    try:
        if cfg.ai_provider == "gemini":
            raw_text = _call_gemini(prompt, cfg)
        else:
            raw_text = _call_openai(prompt, cfg)
    except httpx.TimeoutException as exc:
        raise AIProviderError(
            "AI suggestion request timed out. You can retry, enter items manually, "
            "or load a labeled demo plan.",
            code="timeout",
            status_code=504,
        ) from exc
    except httpx.HTTPStatusError as exc:
        raise AIProviderError(
            f"AI provider rejected the request (HTTP {exc.response.status_code}). "
            "Retry later or use manual entry.",
            code="provider_http_error",
            status_code=502,
        ) from exc
    except httpx.RequestError as exc:
        raise AIProviderError(
            "Could not reach the AI provider. Check connectivity or use manual entry.",
            code="network_error",
            status_code=502,
        ) from exc

    parsed = _extract_json_object(raw_text)
    try:
        plan = AIStructuredPlan.model_validate(parsed)
    except ValidationError as exc:
        raise AIProviderError(
            "AI response failed schema validation. Retry or switch to manual entry.",
            code="schema_validation_failed",
            status_code=502,
        ) from exc

    for task in plan.tasks:
        if task.due_date > event_date:
            raise AIProviderError(
                f"AI suggested task '{task.title}' due after the event date "
                f"({event_date.isoformat()}). Retry or enter tasks manually.",
                code="invalid_task_date",
                status_code=502,
            )

    return plan
