# Definition of Done & Developer Integration Checklist (Bizlytics)

## Backend Developer Checklist (`/backend`)
- [ ] Implement FastAPI endpoints matching `/contracts/openapi.yaml` (`v2.0.0`) using SQLAlchemy (SQLite local / PostgreSQL-ready).
- [ ] Compute all KPIs, Days of Cover, Reorder Point, Suggested Purchase Qty, Gross Profit (`Net Sales - COGS`), RFM, and Market-Basket metrics in Python/Pandas/Statsmodels.
- [ ] Track batch-level expiry dates for perishables (dairy, produce, bakery, frozen).
- [ ] Pass structured calculated analytics to Gemini when `GEMINI_API_KEY` is present in environment variables; return deterministic `analytics_fallback` responses when unavailable.
- [ ] Preserve all uploaded CSV/Excel records without silently discarding rows; return unsupported column explanations in `GET /datasets/{id}/quality-report`.
- [ ] Implement `POST /consent` and `DELETE /data` (DPDP Act 2023).

## Frontend Developer Checklist (`/frontend`)
- [ ] Generate TypeScript client/types from `/contracts/openapi.yaml` (`npm run generate:api`).
- [ ] Serve `/mock-data` via MSW by default and switch to FastAPI seamlessly using `VITE_API_URL`.
- [ ] Render interactive Recharts graphs across Overview, Smart Inventory, Demand Forecasting, Customer Intelligence, and Profit Intelligence.
- [ ] Display clear labels for synthetic demo data, forecast accuracy/limitations, and AI engine mode (`Gemini` vs `Analytics Fallback`).
- [ ] Support English default + Malayalam (`ml`) + Hindi, Tamil, Telugu, Marathi, Bengali via pre-translated `i18next` bundles and optional Sarvam AI translation/voice.
- [ ] Handle loading, empty, error with retry, and low-data-quality states on every screen.
