# Backend Service (`/backend`)

> **Contract-First Boundary:** The backend implementation is owned by the Backend developer and must conform to [`/contracts/openapi.yaml`](../contracts/openapi.yaml).

## Intended Stack
- Python + FastAPI + SQLAlchemy (SQLite local / PostgreSQL-compatible)
- Pandas, NumPy, Scikit-learn, Statsmodels for calculations, RFM, market-basket analysis, and forecasting
- Google Gemini SDK (`GEMINI_API_KEY` from environment) for natural-language explanations grounded strictly in calculated analytics, with deterministic fallback when offline
