# Bizlytics — API & Architecture Conventions (Kerala Supermarket Edition)

**Contract Version:** `2.0.0` (`openapi: 3.0.3`)  
**Freeze Rule:** `/contracts` is the shared source of truth between Frontend and Backend. Any schema change requires a PR to `/contracts` and review by both developers.

## 1. Monorepo Layout
- `/backend` — Python + FastAPI + SQLAlchemy + Pandas + Statsmodels + Scikit-learn + Gemini advisor (owned by Backend developer)
- `/frontend` — React + TypeScript + Vite + Recharts + Tailwind + TanStack Query + i18next + MSW (owned by Frontend developer)
- `/contracts` — OpenAPI 3.0.3 YAML spec, shared TypeScript types, JSON Schemas
- `/mock-data` — Synthetic Kerala Supermarket dataset (*Malabar Fresh Mart*, 96 products across 8 grocery categories, 90-day daily ledger, batch expiries)
- `/docs` — Conventions, Definition of Done, Integration Checklist, Demo Script

## 2. Authoritative Supermarket Formulas
- `Days of Cover = Current Stock / Average Daily Demand`
- `Reorder Point = Average Daily Demand × Supplier Lead Time + Safety Stock`
- `Suggested Purchase Quantity = max(0, ceil(Forecast Demand over Lead & Review Cycle + Safety Stock - Current Stock - Stock In Transit))`
- `Gross Profit = Net Sales - Cost of Goods Sold`
- `Gross Margin (%) = (Gross Profit / Net Sales) × 100`

## 3. Data Formats & Standards
- **Currency:** Integer INR rupees (whole rupees) across JSON payloads (`*_inr`).
- **Timestamps & Dates:** ISO 8601 in India Standard Time (`+05:30`) or `YYYY-MM-DD`.
- **Units:** `kg`, `g`, `litre`, `ml`, `piece`, `packet`, `box`.
- **Language Codes:** `en` (default), `ml` (Malayalam), `hi`, `ta`, `te`, `mr`, `bn`.
- **Synthetic Data Transparency:** Generated demonstration data always carries `is_synthetic_demo: true` and an explicit UI disclosure banner.
- **LLM Guardrail:** Numerical calculations live in Python/Pandas/Statsmodels. Gemini explains structured calculated outputs and never invents KPI numbers.
