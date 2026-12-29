from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Any

import requests
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import GEMINI_API_KEY, GEMINI_MODEL
from ..models import Dataset, Decision
from ..time_utils import now_ist_iso
from .analytics import (
    build_advisor_context,
    build_recommendations,
    data_quality_banner,
    fallback_answer,
    get_active_dataset,
)

SUGGESTED_QUESTIONS = [
    "What should I reorder tomorrow?",
    "Which products are approaching expiry?",
    "Why did my profit decrease?",
    "Which products are not selling?",
    "Which products have the highest profit margins?",
    "How can I reduce inventory costs?",
]


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    label: str
    kind: str  # "gemini" | "openai" | "anthropic"
    base_url: str
    default_model: str
    env_key: str
    key_url: str
    notes: str = ""


PROVIDERS: dict[str, ProviderSpec] = {
    "gemini": ProviderSpec(
        id="gemini",
        label="Google Gemini",
        kind="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        default_model=GEMINI_MODEL or "gemini-2.0-flash",
        env_key="GEMINI_API_KEY",
        key_url="https://aistudio.google.com/apikey",
        notes="Free tier available. Get a key from Google AI Studio.",
    ),
    "openai": ProviderSpec(
        id="openai",
        label="OpenAI (ChatGPT)",
        kind="openai",
        base_url="https://api.openai.com/v1",
        default_model="gpt-4o-mini",
        env_key="OPENAI_API_KEY",
        key_url="https://platform.openai.com/api-keys",
        notes="Uses the OpenAI Chat Completions API.",
    ),
    "openrouter": ProviderSpec(
        id="openrouter",
        label="OpenRouter",
        kind="openai",
        base_url="https://openrouter.ai/api/v1",
        default_model="openai/gpt-4o-mini",
        env_key="OPENROUTER_API_KEY",
        key_url="https://openrouter.ai/keys",
        notes="One key for hundreds of models (OpenAI, Claude, Gemini, Llama and more).",
    ),
    "zai": ProviderSpec(
        id="zai",
        label="Z.ai (GLM)",
        kind="openai",
        base_url="https://api.z.ai/api/paas/v4",
        default_model="glm-4.5-flash",
        env_key="ZAI_API_KEY",
        key_url="https://z.ai/manage-apikey/apikey-list",
        notes="Zhipu AI / Z.ai GLM models via OpenAI-compatible endpoint.",
    ),
    "nvidia": ProviderSpec(
        id="nvidia",
        label="NVIDIA NIM",
        kind="openai",
        base_url="https://integrate.api.nvidia.com/v1",
        default_model="meta/llama-3.1-8b-instruct",
        env_key="NVIDIA_API_KEY",
        key_url="https://build.nvidia.com",
        notes="NVIDIA NIM hosted models (Llama, Nemotron, Mistral and more).",
    ),
    "anthropic": ProviderSpec(
        id="anthropic",
        label="Anthropic (Claude)",
        kind="anthropic",
        base_url="https://api.anthropic.com/v1",
        default_model="claude-3-5-haiku-latest",
        env_key="ANTHROPIC_API_KEY",
        key_url="https://console.anthropic.com/settings/keys",
        notes="Uses the Anthropic Messages API.",
    ),
    "groq": ProviderSpec(
        id="groq",
        label="Groq",
        kind="openai",
        base_url="https://api.groq.com/openai/v1",
        default_model="llama-3.1-8b-instant",
        env_key="GROQ_API_KEY",
        key_url="https://console.groq.com/keys",
        notes="Very fast open-model inference.",
    ),
    "deepseek": ProviderSpec(
        id="deepseek",
        label="DeepSeek",
        kind="openai",
        base_url="https://api.deepseek.com/v1",
        default_model="deepseek-chat",
        env_key="DEEPSEEK_API_KEY",
        key_url="https://platform.deepseek.com/api_keys",
        notes="DeepSeek chat models via OpenAI-compatible API.",
    ),
    "mistral": ProviderSpec(
        id="mistral",
        label="Mistral AI",
        kind="openai",
        base_url="https://api.mistral.ai/v1",
        default_model="mistral-small-latest",
        env_key="MISTRAL_API_KEY",
        key_url="https://console.mistral.ai/api-keys",
        notes="Mistral Small / Large models.",
    ),
    "xai": ProviderSpec(
        id="xai",
        label="xAI (Grok)",
        kind="openai",
        base_url="https://api.x.ai/v1",
        default_model="grok-3-mini",
        env_key="XAI_API_KEY",
        key_url="https://console.x.ai",
        notes="xAI Grok models via OpenAI-compatible API.",
    ),
    "together": ProviderSpec(
        id="together",
        label="Together AI",
        kind="openai",
        base_url="https://api.together.xyz/v1",
        default_model="meta-llama/Llama-3.3-70B-Instruct-Turbo",
        env_key="TOGETHER_API_KEY",
        key_url="https://api.together.ai/settings/api-keys",
        notes="Open-source models hosted by Together AI.",
    ),
}

PROVIDER_ALIASES = {
    "google": "gemini",
    "chatgpt": "openai",
    "gpt": "openai",
    "claude": "anthropic",
    "z.ai": "zai",
    "zhipu": "zai",
    "glm": "zai",
    "nim": "nvidia",
    "nvidia_nim": "nvidia",
    "open-router": "openrouter",
    "grok": "xai",
    "openai-compatible": "custom",
    "openai_compatible": "custom",
    "own": "custom",
    "local": "custom",
}

CUSTOM_PROVIDER_ID = "custom"
_LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "::1", "host.docker.internal")


def _custom_provider_spec(base_url: str) -> ProviderSpec | None:
    """Build an OpenAI-compatible provider spec from a user-supplied base URL."""
    url = (base_url or "").strip().rstrip("/")
    if not url:
        return None
    lower = url.lower()
    if not (lower.startswith("http://") or lower.startswith("https://")):
        return None
    return ProviderSpec(
        id=CUSTOM_PROVIDER_ID,
        label="Custom (OpenAI-compatible)",
        kind="openai",
        base_url=url,
        default_model="",
        env_key="",
        key_url="",
        notes="Your own OpenAI-compatible endpoint (Ollama, LM Studio, LiteLLM, vLLM, a gateway or a proxy).",
    )


def _is_local_base_url(base_url: str) -> bool:
    try:
        from urllib.parse import urlparse

        host = (urlparse(base_url).hostname or "").lower()
    except Exception:  # noqa: BLE001
        return False
    return host in _LOCAL_HOSTS or host.startswith("192.168.") or host.startswith("10.")


def list_providers() -> list[dict[str, Any]]:
    """Public provider metadata for the frontend (never exposes server keys)."""
    out = []
    for spec in PROVIDERS.values():
        env_configured = bool(os.getenv(spec.env_key, "").strip())
        out.append(
            {
                "id": spec.id,
                "label": spec.label,
                "default_model": spec.default_model,
                "key_url": spec.key_url,
                "notes": spec.notes,
                "server_key_configured": env_configured,
            }
        )
    return out


def normalize_provider(provider: str | None) -> str | None:
    if not provider:
        return None
    p = provider.strip().lower()
    p = PROVIDER_ALIASES.get(p, p)
    return p if p in PROVIDERS else None


def resolve_provider_and_key(
    provider: str | None,
    user_key: str | None,
    base_url: str | None = None,
) -> tuple[ProviderSpec | None, str | None, str | None]:
    """Return (provider_spec, api_key, model) or (None, None, None) if no usable key."""
    user_key = (user_key or "").strip() or None
    normalized = normalize_provider(provider)
    raw_base_url = (base_url or "").strip() or None

    if normalized == CUSTOM_PROVIDER_ID or (raw_base_url and not normalized):
        spec = _custom_provider_spec(raw_base_url or "")
        if spec is None:
            return None, None, None
        # Local endpoints (Ollama, LM Studio, ...) often need no API key.
        key = user_key or ("local" if _is_local_base_url(spec.base_url) else None)
        return (spec, key, spec.default_model) if key else (None, None, None)

    if normalized:
        spec = PROVIDERS[normalized]
        key = user_key or os.getenv(spec.env_key, "").strip() or None
        if not key and spec.id == "gemini":
            key = GEMINI_API_KEY or None
        return (spec, key, spec.default_model) if key else (None, None, None)

    # No explicit provider: prefer a user-supplied key with Gemini default,
    # otherwise pick the first provider that has a server-side key configured.
    if user_key:
        return PROVIDERS["gemini"], user_key, PROVIDERS["gemini"].default_model
    for spec in PROVIDERS.values():
        key = os.getenv(spec.env_key, "").strip()
        if key:
            return spec, key, spec.default_model
    return None, None, None


def _build_prompt(question: str, language: str, context: dict[str, Any]) -> tuple[str, str]:
    system = (
        "You are Bizlytics, a practical AI business advisor for a Kerala supermarket. "
        "Answer ONLY using the supplied store analytics JSON. Never invent numbers, products, or trends. "
        "Use Indian rupee formatting (₹) and keep the answer concise (3-5 sentences), specific and actionable. "
        "If the question is in an Indian language or the requested language is not English, reply in that language. "
        "Return STRICT JSON with exactly two keys: "
        '{"answer": "<your grounded answer>", "action_id": "<one action_id from recommendations, or null>"}. '
        "Do not wrap the JSON in markdown fences."
    )
    compact = {
        "dataset": context.get("dataset"),
        "inventory_summary": context.get("inventory_summary"),
        "expiry_buckets": context.get("expiry_buckets"),
        "expiring_batches": context.get("expiring_batches"),
        "profit_summary": context.get("profit_summary"),
        "category_profits": context.get("category_profits"),
        "top_profit_products": context.get("top_profit_products"),
        "declining_margin_products": context.get("declining_margin_products"),
        "slow_moving_capital": context.get("slow_moving_capital"),
        "customer_summary": context.get("customer_summary"),
        "segments": context.get("segments"),
        "basket_associations": context.get("basket_associations"),
        "forecast": context.get("forecast"),
        "recommendations": [
            {
                "action_id": r["action_id"],
                "title": r["title"],
                "category": r["category"],
                "observed": r["observed"],
                "recommended_action": r["recommended_action"],
                "expected_impact": r["expected_impact"],
            }
            for r in context.get("recommendations", [])
        ],
    }
    user = (
        f"Requested language code: {language}\n"
        f"Question: {question}\n\n"
        f"Store analytics JSON:\n{json.dumps(compact, ensure_ascii=False)}"
    )
    return system, user


def _call_gemini(spec: ProviderSpec, api_key: str, model: str, system: str, user: str) -> str:
    url = f"{spec.base_url}/models/{model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {"temperature": 0.25, "maxOutputTokens": 900},
    }
    resp = requests.post(url, params={"key": api_key}, json=payload, timeout=45)
    if resp.status_code >= 400:
        raise RuntimeError(f"Gemini API error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    parts = (
        data.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [])
    )
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise RuntimeError("Gemini returned an empty response")
    return text


def _call_openai_compatible(spec: ProviderSpec, api_key: str, model: str, system: str, user: str) -> str:
    url = f"{spec.base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if spec.id == "openrouter":
        headers["HTTP-Referer"] = "http://localhost:5173"
        headers["X-Title"] = "Bizlytics"
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0.25,
        "max_tokens": 900,
    }
    resp = requests.post(url, headers=headers, json=payload, timeout=45)
    if resp.status_code >= 400:
        raise RuntimeError(f"{spec.label} API error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError(f"{spec.label} returned no choices")
    message = choices[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    text = (content or "").strip()
    if not text:
        raise RuntimeError(f"{spec.label} returned an empty response")
    return text


def _call_anthropic(spec: ProviderSpec, api_key: str, model: str, system: str, user: str) -> str:
    url = f"{spec.base_url.rstrip('/')}/messages"
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "max_tokens": 900,
        "temperature": 0.25,
        "system": system,
        "messages": [{"role": "user", "content": user}],
    }
    resp = requests.post(url, headers=headers, json=payload, timeout=45)
    if resp.status_code >= 400:
        raise RuntimeError(f"Anthropic API error {resp.status_code}: {resp.text[:300]}")
    data = resp.json()
    blocks = data.get("content") or []
    text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text").strip()
    if not text:
        raise RuntimeError("Anthropic returned an empty response")
    return text


def call_llm(spec: ProviderSpec, api_key: str, model: str, system: str, user: str) -> str:
    if spec.kind == "gemini":
        return _call_gemini(spec, api_key, model, system, user)
    if spec.kind == "anthropic":
        return _call_anthropic(spec, api_key, model, system, user)
    return _call_openai_compatible(spec, api_key, model, system, user)


def _parse_llm_json(text: str) -> tuple[str, str | None]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        data = json.loads(cleaned)
        if isinstance(data, dict) and isinstance(data.get("answer"), str):
            action_id = data.get("action_id")
            return data["answer"].strip(), (str(action_id) if action_id else None)
    except Exception:  # noqa: BLE001
        pass
    # Try to extract the first JSON object embedded in text.
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if match:
        try:
            data = json.loads(match.group(0))
            if isinstance(data, dict) and isinstance(data.get("answer"), str):
                action_id = data.get("action_id")
                return data["answer"].strip(), (str(action_id) if action_id else None)
        except Exception:  # noqa: BLE001
            pass
    return cleaned, None


def _decision_log(db: Session) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(Decision).order_by(Decision.recorded_at_ist.desc())).all())
    return [
        {
            "decision_id": d.decision_id,
            "action_id": d.action_id,
            "title": d.title,
            "decision": d.decision,
            "status": d.status,
            "note": d.note,
            "recorded_at_ist": d.recorded_at_ist,
            "expected_impact_inr": d.expected_impact_inr,
        }
        for d in rows
    ]


def build_advisor_recommendations(db: Session) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    recs = build_recommendations(db, dataset)
    return {
        "generated_at_ist": now_ist_iso(),
        "ai_engine": "analytics_fallback",
        "is_fallback": True,
        "data_quality": data_quality_banner(dataset),
        "recommendations": recs,
        "decision_log": _decision_log(db),
    }


def ask_advisor(
    db: Session,
    question: str,
    language: str,
    provider: str | None,
    api_key: str | None,
    model: str | None = None,
    base_url: str | None = None,
) -> dict[str, Any]:
    context = build_advisor_context(db)
    recs = context.get("recommendations", []) if context.get("has_data") else []
    spec, key, default_model = resolve_provider_and_key(provider, api_key, base_url)
    chosen_model = (model or "").strip() or default_model or ""

    answer: str | None = None
    action_id: str | None = None
    used_provider: str | None = None
    used_model: str | None = None
    fallback_reason: str | None = None

    if spec and key and context.get("has_data"):
        system, user = _build_prompt(question, language, context)
        try:
            if spec.id == CUSTOM_PROVIDER_ID and not chosen_model:
                raise RuntimeError("Enter a model name for the custom provider")
            raw = call_llm(spec, key, chosen_model, system, user)
            answer, action_id = _parse_llm_json(raw)
            used_provider = spec.id
            used_model = chosen_model
        except Exception as exc:  # noqa: BLE001
            fallback_reason = str(exc)[:240]
    elif not context.get("has_data"):
        fallback_reason = "No dataset loaded"
    elif not spec or not key:
        fallback_reason = "No API key configured for the selected provider"

    if not answer:
        _, picked = fallback_answer(question, context)
        if picked is not None:
            action_id = picked["action_id"]
        reason = fallback_reason or "AI service is unavailable."
        answer = (
            f"AI service unavailable: {reason} "
            "No fabricated AI response was generated. Configure a valid AI provider API key to enable live AI analysis."
        )
    else:
        picked = next((r for r in recs if r["action_id"] == action_id), None)
        if picked is None:
            _, picked = fallback_answer(question, context)
            if picked is not None:
                action_id = picked["action_id"]

    response: dict[str, Any] = {
        "query_id": f"adv_{int(__import__('time').time() * 1000)}",
        "question": question,
        "language": language,
        "ai_engine": "gemini" if used_provider else "analytics_fallback",
        "is_fallback": used_provider is None,
        "answer": answer,
        "recommendation": picked,
        "suggested_questions": SUGGESTED_QUESTIONS,
        "answered_at_ist": now_ist_iso(),
        # Optional additive fields (contract-compatible) for multi-provider transparency.
        "ai_provider": used_provider,
        "ai_model": used_model,
        "fallback_reason": fallback_reason,
    }
    return response


def respond_to_action(db: Session, action_id: str, decision: str, note: str | None) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    recs = build_recommendations(db, dataset)
    rec = next((r for r in recs if r["action_id"] == action_id), None)
    status_map = {"accept": "accepted", "modify": "modified", "dismiss": "dismissed"}
    next_status = status_map.get(decision, "open")
    title = rec["title"] if rec else "Supermarket Recommendation"
    expected_impact = rec.get("expected_impact_inr") if rec else None
    record = Decision(
        decision_id=f"dec_{int(__import__('time').time() * 1000)}",
        action_id=action_id,
        title=title,
        decision=decision,
        status=next_status,
        note=note or None,
        recorded_at_ist=now_ist_iso(),
        expected_impact_inr=expected_impact,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return {
        "decision_id": record.decision_id,
        "action_id": record.action_id,
        "title": record.title,
        "decision": record.decision,
        "status": record.status,
        "note": record.note,
        "recorded_at_ist": record.recorded_at_ist,
        "expected_impact_inr": record.expected_impact_inr,
    }
