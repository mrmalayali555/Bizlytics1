# Bizlytics Frontend (`/frontend`)

React + TypeScript + Vite + Recharts + Tailwind + TanStack Query + i18next + MSW application for **Bizlytics (Kerala Supermarket Analytics)**.

## Modules & Interactive Charts
1. `/overview` — Business Overview (Today/7D/30D/90D sales, gross profit, margin %, bills, avg bill, Daily/Weekly Revenue & Profit chart, Top Categories chart, Best Products chart & table)
2. `/inventory` — Smart Inventory & Batch Expiry (Category Stock Valuation vs At-Risk chart, Batch Expiry Timeline chart, Days of Cover, Reorder Point, Suggested Purchase Qty, batch expiry tracker)
3. `/forecast` — Demand Forecasting (7-day / 30-day actual vs predicted chart with confidence band, Category Forecast chart, Day-of-Week pattern chart, Product-level drill-down, Model accuracy & limitations)
4. `/profit` — Profit Intelligence (Net sales vs COGS vs Gross Profit charts, category margins, discount & return impact, declining margins, slow-moving capital)
5. `/customers` — Customer Intelligence & Market Basket (RFM segments chart, Market-Basket Confidence % chart, co-occurrence merchandising tips, high-value & inactive customer list)
6. `/advisor` — AI Business Advisor (Grounded Q&A, Gemini / Analytics fallback indicator, Voice input, Malayalam/Hindi/Tamil/Telugu/Marathi/Bengali/English switcher, 5-part structured recommendations & decision log)
7. `/upload` — POS CSV/Excel Upload, Column Mapping, Unsupported-Field Disclosure, Quality Report & Synthetic Demo Loader
8. `/settings` — Store Profile, Language Selector, QA State Previewer, and DPDP `DELETE /data`

## Commands
```bash
npm install
npm run generate:api   # regenerate src/api/schema.d.ts from ../contracts/openapi.yaml
npm run dev            # http://localhost:5173 (uses MSW mock API by default)
npm run typecheck
npm run build
```

Set `VITE_API_URL=http://localhost:8000/v1` in `frontend/.env.local` to switch from MSW mocks to the FastAPI backend.
Set `VITE_SARVAM_API_KEYS=key1,key2` (automatic multi-key failover for Sarvam Translate, Voice STT `saaras:v4`, and Text-to-Speech `bulbul:v3`) and `VITE_GEMINI_API_KEY=...` in `frontend/.env.local` (never committed) to enable Gemini analysis + dynamic chart generation in the right-side AI Agent.
