# Bizlytics — AI-Enabled Supermarket & Retail Business Doctor

**KLWIC Business Analytics Hackathon**  
Theme: Empowering MSMEs through Data-Driven Intelligence  
Tagline: *Turn everyday shop bills and paper notebooks into clear business decisions—in your own language.*

---

## Basic Details

**Team Name:** Pseudo Coderzz

**Team Leader:** Niranjana KS

**Team Members:**
- Niranjana KS *(Team Leader)*
- Justin K James
- Nikhil Dath
- Ajay Krishna KS

**Primary Submission Repository:** https://github.com/mrmalayali555/bizlytics2  
**Companion Repository:** https://github.com/mrmalayali555/Bizlytics1  
**Hosted Project Link:** https://bizlytics1.vercel.app *(Instant demo access enabled directly on `/overview`)*

---

## Project Description

**Bizlytics** is an AI-powered, voice-first business analytics and decision-support Progressive Web App (PWA) designed specifically for small and medium Indian supermarkets and local neighbourhood stores (*Malabar Fresh Mart, Kochi, Kerala* demonstration). Unlike analytics tools built only for data scientists, Bizlytics lets store owners—including elders and first-time smartphone users with limited English or technical literacy—import **either POS CSV/Excel exports or photographs/PDFs of handwritten paper registers** (via **Sarvam Document Intelligence OCR**), hear insights spoken aloud in **7 regional Indian languages**, prevent daily staple stockouts and spoilage, diagnose sudden 7-day sales drops, and send personalized **Sunday → Saturday WhatsApp win-back coupons** directly from verified store numbers.

---

## Problem Statement

Walk into any small supermarket or village grocery store across Kerala at 8:00 PM. Behind the counter sits an owner like *Anand* (*Malabar Fresh Mart*):

- Half his billing sits inside POS CSV exports or Tally sheets he never opens because he cannot write Excel formulas.
- The rest—afternoon loose-produce rushes, wholesale dairy bills, and quick counter sales—lives in **handwritten Malayalam or Hindi paper notebooks**.
- When cash feels tight at month-end, he cannot tell whether money leaked from **flat discounts on low-margin Palakkad Matta Rice**, **expired chilled milk and bread batches**, **excess specialty stock sitting untouched for 90 days**, or **regular Sunday families who quietly stopped visiting two months ago**.
- Most dashboards greet him with dense English jargon (`MAPE`, `cohort churn`, `COGS variance`) and blank charts. A local store owner in a small town should not need a data science degree—or even fluent English literacy—to ask his own shop data: *"Why did my sales drop this week?"* or *"Which items will run out before Monday?"*

---

## Proposed Solution

We built **Bizlytics** around one core conviction: **analytics should speak the shopkeeper's language, meet both digital and paper workflows, and never hallucinate a single rupee.**

### A Day in the Shop with Bizlytics
1. **Opens Directly Without Friction (Zero Barriers):** Judges and store owners land straight on `/overview` with an immediate Store Health Score (`0–100`), Today vs Yesterday sales, 7-day vs 30-day revenue, gross profit vs COGS, and stock/expiry alerts in plain Indian Rupee grouping (`₹44,87,763` / `₹44.88 L`).
2. **Even a Non-Educated Shopkeeper Can Talk to His Shop in His Native Tongue:**
   - Tapping the VS Code–style collapsible **AI Agent** opens large, tactile cards in **Malayalam (`മലയാളം`), Hindi (`हिन्दी`), Tamil (`தமிழ்`), Telugu (`తెలుగు`), Marathi (`मराठी`), Bengali (`বাংলা`), or English**.
   - Every prompt and answer includes a one-tap **Read Aloud (`Sarvam Bulbul TTS`)** button, **Voice Recording (`Sarvam Saaras STT` + Web Speech fallback)**, and an optional **Live Voice Conversation** mode (kept silent by default so audio never blares uninvited).
3. **Reads Handwritten Paper Bills (`Indus by Sarvam Document OCR`):**
   - In **Data Upload**, owners simply select *"Which language is on this paper bill?"* (`Malayalam`, `Hindi`, `English`, `Tamil`, etc.) and *"Handwritten vs Printed"*.
   - Sarvam's `doc-ai/v1` extracts the table into an **editable human-in-the-loop review grid** mapped to supermarket SKUs—never silently importing guessed numbers until the owner confirms (with a transparent **OCR Demonstration Mode** fallback if offline).
4. **Explains *Why* Sales Dropped & *What* to Order Tomorrow:**
   - Python/TypeScript formulas compute **Days of Cover**, **Reorder Point (`Daily Demand × Lead Time + Safety Stock`)**, **Gross Margin**, **Non-Overlapping Batch Expiry Windows**, and **7-Day Sales Variance Drivers** (`bill count Δ`, `avg bill value Δ`, and stockout drag).
   - **Google Gemini** (plus 12 optional providers via `/advisor`) interprets only pre-calculated store JSON to explain *Observed Evidence → Explanation → Action → Supported Impact → Data Limitations*.

### How Bizlytics Differs from Generic Dashboards

| Challenge | Typical Hackathon Dashboard | Bizlytics (Pseudo Coderzz) |
|---|---|---|
| **Paper Records** | Assumes clean CSV/SQL databases exist | **Indus by Sarvam OCR** digitizes handwritten & printed Malayalam/Hindi/English bills into an editable review table |
| **Non-Technical / Rural Accessibility** | English-only dense tables & technical KPIs | **7 Indian languages**, speaker button on every message, **Sarvam STT/TTS voice chat**, and plain action cards (`INR ₹`) |
| **AI Trustworthiness** | Lets LLM guess revenue or draw random charts | **Deterministic calculation engine** computes every rupee; AI only explains verified JSON & draws charts only when comparing trends |
| **Customer Retention** | Passive RFM pie charts nobody acts on | **Customer 360 Cadence Engine**: spots Sunday regulars for **Saturday WhatsApp coupons**, missed Sundays for **Next Saturday**, and 60d churn win-backs |
| **Seasonality Discovery** | Hardcoded static holiday popups | **Autonomous Live Signals** (`Open-Meteo` Kochi weather + `Wikimedia` festival context anchored to IST date + 365-day YoY history) |
| **Cash Flow vs Inventory** | Confuses unsold stock clearance with profit | Explicitly separates **Working Capital freed** from **Gross Profit earned**, and **Fixed monthly overhead** from **Variable COGS** in the What-If Simulator |

---

## Key Features

- **Business Overview & Health Summary (`/overview`):** Real-time Business Health Score (`Rev`, `Margin`, `Stock`, `Capital`), Today vs Yesterday (`-0.7%`) and 7-day vs 30-day revenue cards, editable monthly sales target pace projections (`Remaining Target`, `Required Daily Avg`), Best/Least-selling products & departments, Strongest (`Aug` Onam peak) & Weakest (`Feb`) months, and grounded Cash-Flow summary.
- **Intelligent Inventory, Velocity & Purchase Order Pipeline (`/inventory`, `/suppliers`):**
  - Classifies all 90 Kerala SKUs into **Fast**, **Medium**, **Overstocked (`≥35d cover`)**, **Slow-Moving (`45–89d`)**, and **Dead Stock (`≥90d`)**.
  - Separates non-overlapping batch expiry risk (**Already Expired**, **1–3 days**, **4–7 days**, **8–14 days**) to avoid double-counting.
  - Supports **Manual Stock Batch Receipts**, **CSV/Excel bulk import**, **Scheduled Purchase Orders**, and live **`Pending → Ordered (In Transit) → Received (+Shelf Stock)`** transitions synced across Inventory, Suppliers, and Advisor context.
- **Seven-Day Sales Decline Diagnostics (`/sales`):** Compares current 7 days against previous 7 days (`bill count Δ`, `average bill value Δ`, stockout-exposed categories), cleanly separating **`Measured Facts`** from **`Analytical Hypotheses & Recommended Actions`**, alongside 1-year (`365d`) festival vs weekday footfall comparisons (`Onam`, `Vishu`, `Diwali`, `Christmas`).
- **Demand Forecasting (`/forecast`):** Category and SKU-level `7d` and `30d` forecasts with confidence bands (`86% CI`, `MAPE 6.4%`), historical actuals vs predicted separation, weekday curves, and explicit statistical limitations.
- **Customer 360 Intelligence & WhatsApp Recovery (`/customers`):** Click any customer to inspect 90-day visit cadence, favourite SKUs, purchase bills, random walk-in/cohort simulation (`Add Walk-In` / `Shuffle Shoppers`), and pre-filled **WhatsApp deep-link coupons** tailored by behavioural stage (`Saturday → Sunday`, `Missed Sunday → Next Saturday`, `60+ Day Win-Back`), plus Market-Basket product affinity pairs (`Bread + Milk`).
- **Profit Intelligence & Fixed-Cost What-If Simulator (`/profit`, `/advisor`):** Tracks net sales, COGS, gross margin drops, discount leakage, perishable spoilage/returns, and slow-moving locked capital—paired with a pricing, supplier-cost, demand, extra-discount, and monthly fixed-overhead (`₹2,45,000` default) scenario simulator.
- **Dual-Mode Upload (POS CSV/Excel + Paper Document OCR) (`/upload`):** Preserves malformed CSV/Excel rows cleanly (`0 silent drops`) with quality scoring (`92/100`), unsupported-column explanations, and auto-applied column mapping alongside the Sarvam Paper OCR verification workflow.
- **Installable Offline-First PWA & DPDP Act 2023 Readiness (`/settings`):** Configured with `vite-plugin-pwa` (Workbox service worker), OpenAPI 3.0.3 contracts (`/contracts/openapi.yaml`), multi-key Gemini/Sarvam Edge proxies (`/api/ai`, `/api/voice`, `/api/doc-ocr`), runtime browser key override, and DPDP data erasure (`DELETE /data`).

---

## Technical Details

- **Languages:** TypeScript 5.7, Python 3.11
- **Frontend & PWA:** React 18, Vite 6, Tailwind CSS, TanStack Query, Recharts + Shadcn UI chart primitives, `i18next` / `react-i18next`, React Router v7, `openapi-fetch`, MSW (Mock Service Worker), `vite-plugin-pwa`
- **Backend & Contracts:** FastAPI, SQLAlchemy 2.0, Pydantic v2, OpenPyXL, NumPy, PyJWT, Pytest, OpenAPI 3.0.3 YAML (`contracts/openapi.yaml`)
- **AI, Voice & External Signals:**
  - **Google Gemini:** Dual-key failover across `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-flash-lite-latest`, `gemini-2.5-pro`, and `gemini-4-hydrogen`, plus 12 configurable provider specs (`OpenAI`, `OpenRouter`, `Claude`, `Groq`, `DeepSeek`, `Mistral`, `xAI`, `Z.ai`, `NVIDIA NIM`, `Together`, Custom/Ollama)
  - **Sarvam AI Suite:** `mayura:v1` (7-language translation), `saaras:v4` (speech-to-text), `bulbul:v3` (text-to-voice), `doc-ai/v1` (`POST /job/digitise` → poll `/status` → ZIP extract HTML tables)
  - **Live Context APIs:** Open-Meteo 5-day Kochi weather + Wikimedia holiday calendar search anchored to real-time IST date

### System Architecture

```text
  Digital POS (CSV / Excel)            Handwritten Paper Bills (Photo / PDF)
             │                                           │
             ▼                                           ▼
  Quality Validator (0 silent drops)       Sarvam Document OCR (/api/doc-ocr)
             │                               + Editable Human Review Table
             └───────────────────┬───────────────────────┘
                                 ▼
         Reconciled Analytics & Store Ledger (Python FastAPI / MSW)
          ├─ 365-Day Daily Ledger & 7-Day Variance Diagnostics
          ├─ Inventory Engine: Days of Cover, ROP, FIFO Expiry, PO Queue
          ├─ Profit, Holt-Winters Forecast & Customer 360 Cadence Engine
          └─ Open-Meteo Kochi Weather + Kerala Festival Context (IST)
                                 │
                                 ▼
        Grounded AI Advisor (Gemini + 12 Providers + Deterministic Fallback)
                                 │
                                 ▼
       Installable PWA Dashboard + Sarvam Multilingual Voice Agent (7 Languages)
```

---

## Data Analytics and AI

- **Dataset:** Internally reconciled **365-day synthetic Kerala supermarket dataset** (*Malabar Fresh Mart, Kochi, Kerala* — `2025-12-30` to `2026-12-29`, 90 products across 8 departments generated reproducibly by `backend/calibrate_demo_dataset.py` and explicitly labeled as synthetic demonstration data). Encodes Friday–Sunday family shopping traffic, payday restocking spikes, 2026 seasonal surges (*Makara Vilakku*, *Eid*, *Vishu*, *Onam*, *Diwali*, *Christmas*), slow specialty SKUs, expiring chilled batches, and a measurable `-7.4%` post-Christmas 7-day dip.
- **Data Analysis:** Overview (`30d`: `₹44,87,763`), Profit (`₹9,95,034` gross profit at `22.2%`), Inventory (`₹16,14,290` stock valuation; `₹4,09,481` calculated PO budget), Sales Variance, and Forecast all pull from reconciled store truth—plus live additions from `storeLedger.ts` when manual stock, PO receipts, or verified OCR imports occur.
- **AI and Forecasting:** Demand predictions combine Holt-Winters / weekday seasonality with `MAPE 6.4%` and `86%` confidence intervals over `7d` and `30d` horizons. Rather than allowing an LLM to guess metrics, `buildStoreAnalyticsContext()` feeds exact computed JSON to Gemini and enforces deterministic calculation fallbacks whenever AI APIs are offline or unconfigured.
- **Insights and Recommendations:** Recommendations report **Observed Evidence**, **Supporting Data**, **Why It Matters**, **Recommended Action**, **Estimated Financial Impact** (labeled as estimate), and explicit **Data Limitations** (such as unlogged stockout lost sales and omitted utility/credit payables ledgers).

---

## Business Impact

- **Inclusion for Non-Literate & Regional MSME Owners:** Removes the English-only software barrier with 7-language spoken Q&A, paper notebook OCR digitization, and plain rupee guidance (`₹` in Lakhs/Crores).
- **Working Capital & Waste Recovery:** Identifies slow/dead specialty stock (`₹36,140` locked) and overstocked active items (`10` SKUs `≥35d` cover) so owners stop tying up cash needed for fast-moving daily staples (`Rice`, `Milk`, `Coconut Oil`), while highlighting `≤7 day` batches before 100% expiry loss.
- **Repeat Footfall Retention:** Turns passive bill history into weekly WhatsApp retention workflows that protect weekend supermarket revenue.
- **Zero-Cost Adoption Path:** Runs offline-ready as an installable mobile/desktop PWA starting from simple CSVs or paper photos, scaling up cleanly to FastAPI + PostgreSQL/SQLite.

---

## Installation and Setup

### Installation
```bash
# 1. Install frontend dependencies
cd frontend
npm install

# 2. (Optional) Install Python FastAPI backend dependencies
cd ../backend
pip install -r requirements.txt
```

### Run
```bash
# Start interactive frontend (runs standalone with MSW demo data + 365d supermarket engine)
cd frontend
npm run dev

# (Optional) Start live FastAPI backend on port 8000
cd ../backend
uvicorn main:app --port 8000 --reload
```

**Environment Configuration (No Secrets in Git):**
- **Vercel Server Proxies (recommended for public hosting):** Add `GEMINI_API_KEYS` and `SARVAM_API_KEYS` (comma-separated for multi-key failover) in Vercel → Project Settings → Environment Variables.
- **Optional Local / FastAPI Overrides:** Use gitignored `frontend/.env.local` (`VITE_GEMINI_API_KEYS`, `VITE_SARVAM_API_KEYS`, `VITE_API_URL=http://127.0.0.1:8000/v1`) or enter keys safely at runtime inside `/settings`. Never commit `.env` files or API keys to GitHub.

---

## Verification

- **Frontend TypeScript (`npm run typecheck`):** `0` errors.
- **Vite Production + PWA Build (`npm run build`):** Built cleanly (`dist/manifest.webmanifest` + `dist/sw.js` generated via `vite-plugin-pwa`).
- **Backend Analytics Unit Tests (`py -m pytest backend/tests/test_analytics.py -v`):** `4/4` passed (`test_inventory_formulas`, `test_what_if_separates_fixed_and_variable_costs`, `test_csv_preserves_malformed_rows`, `test_business_health_from_mock_json`).
- **Browser End-to-End QA (`http://127.0.0.1:5173/`):** Verified zero-login entry onto `/overview`, manual stock receipt (`+50` Rice), PO lifecycle (`Pending → Ordered → Received`), `Overstocked` filtering, Paper OCR language selection + editable review import updating live `/overview` KPIs, 7-day sales diagnostics across `/sales` & `/advisor`, and mobile layout responsiveness (`375×812`) with `0` console errors.

---

## Project Demo

- **Live Hosted App:** https://bizlytics1.vercel.app *(Instant Demo Mode opens directly onto `/overview`)*
- **Suggested 3-Minute Judge Walkthrough:** `/overview` (Health Score + Today vs Yesterday + Strongest/Weakest Month) → `/sales` (7-Day Variance Diagnostics & 1Y Festival Traffic) → `/inventory` (`Add Stock Manually` + `Pending → Ordered → Received` PO + Expiry timeline) → `/upload` (`Paper Bill OCR` in Malayalam/Hindi + Editable Review Import) → `/customers` (Click customer → Sunday → Saturday WhatsApp coupon) → **Right AI Agent** (Speak/ask in regional language with live graph & TTS).

---

## Team Contributions

**Team Pseudo Coderzz:**
- **Niranjana KS *(Team Leader)*, Justin K James, Nikhil Dath, Ajay Krishna KS:** Jointly designed and delivered the full-stack Bizlytics architecture—covering Kerala supermarket problem framing, unified 365-day dataset calibration, deterministic inventory/profit/forecasting calculations, FastAPI & OpenAPI contracts, React + TypeScript PWA dashboards, Sarvam AI multilingual voice & Paper Document OCR integration, Customer 360 WhatsApp retention workflows, and end-to-end verification.

---
Built by **Team Pseudo Coderzz** for the **KLWIC Business Analytics Hackathon**.
