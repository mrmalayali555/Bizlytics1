"""Convenience entry point: `uvicorn main:app --port 8000` from the backend folder."""

from app.main import app  # noqa: F401

__all__ = ["app"]
