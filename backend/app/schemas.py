from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

LanguageCode = Literal["en", "ml", "hi", "ta", "te", "mr", "bn"]


class LoginRequest(BaseModel):
    phone_or_email: str = Field(min_length=1)
    otp_or_password: str = Field(min_length=1)


class ConsentRequest(BaseModel):
    purpose_version: str
    accepted: bool
    purposes: list[str]
    language: LanguageCode | None = "en"


class ColumnMappingRequest(BaseModel):
    mappings: dict[str, str]


class ActionRespondRequest(BaseModel):
    decision: Literal["accept", "modify", "dismiss"]
    note: str | None = None


class AdvisorAskRequest(BaseModel):
    question: str = Field(min_length=1)
    language: LanguageCode = "en"
    # Optional convenience fields: users can also send these via headers
    # (X-AI-Provider, X-AI-Api-Key / X-Gemini-Api-Key, X-AI-Model).
    provider: str | None = None
    api_key: str | None = None
    model: str | None = None
    # For provider="custom": any OpenAI-compatible base URL (e.g. http://localhost:11434/v1)
    base_url: str | None = None
