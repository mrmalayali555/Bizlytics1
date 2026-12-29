# Bizlytics — AI-Enabled Supermarket Business Analytics

**KLWIC Business Analytics Hackathon**  
Theme: Empowering MSMEs through Data-Driven Intelligence

## Basic Details

**Team Name:** Pseudo Coderzz

**Team Leader:** Niranjana KS

**Team Members:**
- Niranjana KS *(Team Leader)*
- Justin K James
- Nikhil Dath
- Ajay Krishna KS

**Repository:** https://github.com/mrmalayali555/bizlytics2  
**Hosted Project Link (if available):** https://bizlytics1.vercel.app *(demo bypass enabled on `/overview` once deployed from `bizlytics2`)*

## Project Description
**Bizlytics** (*Turn supermarket data into smarter business decisions*) is an AI-powered business intelligence and decision-support platform built for Indian MSME supermarkets and retail stores. It supports both digital POS/CSV billing sheets and handwritten paper bills via OCR, turning raw transaction records into revenue KPIs, inventory reorder calculations, expiry alerts, 7-day sales decline diagnostics, demand forecasts, and grounded AI recommendations.

## Problem Statement
Small and medium Indian supermarkets generate daily sales bills, purchase registers, and stock sheets—either in POS/Excel tools or handwritten counter notebooks—but owners lack affordable tools to reconcile profit margins, calculate supplier reorder points, spot slow-moving working capital, diagnose sudden 7-day revenue drops, or ask business questions in their preferred regional language.

## Proposed Solution
Bizlytics pairs deterministic retail analytics (`Recharts` dashboards + Python FastAPI/SQLAlchemy calculation formulas) with multi-language **Sarvam AI** voice/translation/Document OCR and grounded **Google Gemini** natural-language business explanations:
1. **Unifies 365-Day Store Data:** Reconciles daily sales, COGS, gross profit, category shares, weekday/festival patterns, and 90-SKU stock/expiry batches from one underlying dataset.
2. **Bridges Paper Records to Digital Analytics:** Integrates Sarvam Document Intelligence (`doc-ai/v1`) with language selection (`ml`, `en`, `hi`, `ta`, `te`, `mr`, `bn`) plus an editable review table and an explicit Demonstration Mode fallback.
3. **Explains Why & What to Do Next:** Calculates Reorder Points, Days of Cover, 7-day sales variance drivers (`Measured Facts` vs `Analytical Hypotheses`), and grounded AI advisor answers with automatic deterministic fallbacks.

## Key Features
- **Instant Hackathon Demo Access:** Loads directly into `/overview` for *Malabar Fresh Mart (Kochi, Kerala)* with clear *Synthetic Demonstration Dataset* labeling.
- **Business Overview & Health Summary:** Displays Today vs Yesterday revenue, 7-day vs 30-day sales, Today's bill count, gross profit/margin, Business Health score, configurable sales target ring, Best/Least products & categories, Strongest (Aug Onam peak) & Weakest (Feb) months, and Cash-Flow vs Working Capital separation.
- **Intelligent Inventory & Purchase Orders:** Classifies Fast, Medium, Overstocked (`≥35d cover`), Slow-Moving, and Dead Stock; separates non-overlapping `Already Expired`, `1–3d`, `4–7d`, and `8–14d` expiry windows; includes manual stock receipt entry and live `Pending → Ordered → Received` Purchase Orders.
- **Seven-Day Sales Decline Diagnostics:** Compares the last 7 days against the prior 7 days (`bill count Δ`, `avg bill value Δ`, stockout-constrained categories/items) separating measured facts from analytical hypotheses.
- **Paper Bill OCR + CSV Quality Import:** Supports CSV/Excel POS import (preserving malformed rows cleanly with automated column mapping) and Paper Document OCR (`Indus by Sarvam` + editable verification table before confirm-import).
- **Multilingual AI Business Advisor & Right Voice Sidebar:** Grounded Gemini analysis (dual-key + Edge proxy), What-If Profit Simulator (separating fixed monthly overhead from variable COGS), customer cadence retention analysis, and Sarvam voice TTS/STT across 7 Indian languages.

## Technical Details
- **Languages:** TypeScript, Python 3.11
- **Frontend:** React 18, Vite 6, Tailwind CSS, TanStack Query, Recharts / Shadcn chart primitives, i18next, React Router, MSW (demo mock service worker)
- **Backend:** FastAPI, SQLAlchemy, Pydantic, OpenPyXL, NumPy, PyJWT
- **AI & Voice:** Google Gemini (`generateContent` / Edge proxy `/api/ai`), Sarvam AI (`mayura:v1` translate, `saaras:v4` STT, `bulbul:v3` TTS, `doc-ai/v1` Document OCR via `/api/voice` & `/api/doc-ocr`), Open-Meteo & Wikimedia live signals

### System Architecture
```text
CSV / Excel / Paper Bill (Sarvam OCR + Review)
                 │
                 ▼
  Store Analytics Engine (Python FastAPI / MSW + Store Ledger)
     ├─ Inventory Formulas: Days of Cover, ROP = Demand × LeadTime + Safety
     ├─ 365-Day & 7-Day Variance Diagnostics + Demand Forecast
     └─ Profit Intelligence & Customer Cadence
                 │
                 ▼
    Grounded AI Layer (Gemini + Deterministic Analytics Fallback)
                 │
                 ▼
  Multilingual React Dashboard + Sarvam Voice Agent (en/ml/hi/ta/te/mr/bn)
```

## Data Analytics and AI
- **Dataset:** Coherent 365-day synthetic Kerala supermarket dataset (*Malabar Fresh Mart, Kochi* — `2025-12-30` to `2026-12-29`, 90 SKUs across 8 categories generated by `backend/calibrate_demo_dataset.py`, clearly labeled as synthetic demonstration data). Includes Vishu, Onam, Diwali, Eid, and Christmas seasonality plus post-festival 7-day normalization and stockout constraints.
- **Data Analysis:** Deterministic metrics ensure identical totals across Overview, Profit, Inventory, Forecast, and Sales modules. CSV uploads validate schema/types without silently discarding malformed rows.
- **AI and Forecasting:** Holt-Winters / day-of-week demand forecasting (`7d` and `30d` horizons with MAPE/confidence bounds and stated limitations). Gemini receives pre-calculated structured JSON (`buildStoreAnalyticsContext`) rather than computing authoritative KPIs itself, falling back to deterministic calculations whenever keys are absent.
- **Insights and Recommendations:** Every action pairs observed evidence, supporting figures, why it matters, recommended step, estimated rupee impact, and data limitations.

## Business Impact
Enables non-technical supermarket owners to prevent stockouts on high-turn staples (`Rice`, `Milk`, `Coconut Oil`), mark down 1–7 day expiring dairy/bakery batches before total write-off, halt unnecessary POs on overstocked/slow SKUs, digitize paper bills through editable OCR review, and ask voice questions in Malayalam, Hindi, Tamil, Telugu, Marathi, Bengali, or English.

## Installation and Setup

### Installation
```bash
# Frontend
cd frontend
npm install

# Backend (optional local FastAPI server)
cd ../backend
pip install -r requirements.txt
```

### Run
```bash
# 1. Start frontend (runs standalone with MSW demo data by default)
cd frontend
npm run dev

# 2. (Optional) Start FastAPI backend on port 8000
cd ../backend
uvicorn main:app --port 8000 --reload
```

For Vercel server-side AI/Voice without exposing keys in client bundles, set `GEMINI_API_KEYS` and `SARVAM_API_KEYS` in Vercel Project Environment Variables. Never commit `.env` or secret API keys to GitHub.

## Verification
- Frontend TypeScript (`npm run typecheck`): 0 errors
- Frontend Vite Production Build (`npm run build`): built cleanly
- Backend Analytics Unit Tests (`py -m pytest backend/tests/test_analytics.py -v`): 4/4 passed (`calculate_reorder_point`, `calculate_days_of_cover`, `simulate_what_if_scenario`, malformed CSV row preservation, business health scoring)

## Team Contributions
- **Team Pseudo Coderzz (Niranjana KS, Justin K James, Nikhil Dath, Ajay Krishna KS):** Collaborative end-to-end work across retail analytics modeling, 365-day Kerala supermarket dataset calibration, React + TypeScript dashboards, FastAPI backend contracts, Sarvam Document OCR & voice integration, Gemini advisor workflows, and testing.

---
Built for the KLWIC Business Analytics Hackathon.
