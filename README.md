# Bizlytics — AI Business Analytics for Indian Supermarkets

**Tagline:** *Turn supermarket data into smarter business decisions.*

Built for small and medium Indian grocery supermarkets (designed around a Kerala supermarket), Bizlytics turns POS bills, product catalogues, batch expiries, and supplier lead times into clear KPIs, interactive charts, inventory reorder decisions, demand forecasts, and grounded AI advice.

## Monorepo Structure
- `/contracts` — Frozen OpenAPI 3.0.3 spec (`openapi.yaml`), TypeScript types, and JSON Schemas
- `/mock-data` — Synthetic 90-day Kerala supermarket dataset (*Malabar Fresh Mart*, 96 products across 8 grocery categories, batch expiries, market-basket pairs, sample CSV)
- `/docs` — Conventions, Definition of Done, Integration Checklist, Demo Script
- `/frontend` — React + TypeScript + Vite + Tailwind + TanStack Query + Recharts + i18next + MSW application
- `/backend` — Reserved for Python + FastAPI + Pandas + Statsmodels + Gemini backend implementation

## Quick Start (Frontend with Mock API)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Set `VITE_API_URL=http://localhost:8000/v1` in `frontend/.env.local` when switching to the FastAPI backend.
