from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Dict, List, Optional
import httpx
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from analytics import (
    IST,
    compute_business_health,
    load_mock_json,
    now_ist,
    simulate_what_if_scenario,
    validate_and_parse_csv,
)

app = FastAPI(
    title="Bizlytics Retail Analytics API",
    version="2.0.0",
    description="Grounded FastAPI backend for Indian MSME supermarket analytics, forecasting, and AI advisory.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STATE: Dict[str, Any] = {
    "data_erased": False,
    "consent_accepted": True,
    "advisor": load_mock_json("advisor-recommendations.json"),
    "uploaded_quality_reports": {},
    "uploaded_datasets": {},
}


class LoginBody(BaseModel):
    phone_or_email: str
    otp_or_password: str


class ConsentBody(BaseModel):
    purpose_version: str
    accepted: bool
    purposes: List[str]
    language: Optional[str] = "en"


class RespondBody(BaseModel):
    decision: str
    note: Optional[str] = None


class AskBody(BaseModel):
    question: str
    language: str = "en"


class SimulatorBody(BaseModel):
    base_sales_inr: int
    base_cogs_inr: int
    fixed_monthly_cost_inr: int = 245000
    price_change_pct: float = 0.0
    supplier_cost_change_pct: float = 0.0
    demand_change_pct: float = 0.0
    extra_discount_pct: float = 0.0


@app.get("/health")
def health():
    return {"status": "ok", "timestamp_ist": now_ist()}


@app.post("/v1/auth/login")
def login(_: LoginBody):
    return load_mock_json("auth-login.json")


@app.get("/v1/me")
def me():
    data = load_mock_json("me.json")
    data["consent"] = load_mock_json("consent.json") if STATE["consent_accepted"] else None
    if STATE["data_erased"]:
        data["active_dataset"] = None
    return data


@app.post("/v1/consent")
def record_consent(_: ConsentBody):
    STATE["consent_accepted"] = True
    consent = load_mock_json("consent.json")
    consent["recorded_at_ist"] = now_ist()
    return consent


@app.delete("/v1/data")
def delete_data():
    STATE["data_erased"] = True
    res = load_mock_json("data-delete.json")
    res["deleted_at_ist"] = now_ist()
    return res


@app.post("/v1/datasets/upload", status_code=201)
async def upload_dataset(file: Optional[UploadFile] = File(default=None)):
    STATE["data_erased"] = False
    if file is None:
        return load_mock_json("datasets-upload.json")
    raw_bytes = await file.read()
    filename = file.filename or "upload.csv"
    if filename.lower().endswith(".csv"):
        upload_res, quality_res = validate_and_parse_csv(raw_bytes.decode("utf-8", errors="replace"), filename)
        STATE["uploaded_datasets"][upload_res["dataset_id"]] = upload_res
        STATE["uploaded_quality_reports"][upload_res["dataset_id"]] = quality_res
        return upload_res
    res = load_mock_json("datasets-upload.json")
    res["filename"] = filename
    res["is_synthetic_demo"] = False
    return res


@app.get("/v1/datasets/{dataset_id}/quality-report")
def get_quality_report(dataset_id: str):
    if dataset_id in STATE["uploaded_quality_reports"]:
        return STATE["uploaded_quality_reports"][dataset_id]
    rep = load_mock_json("datasets-quality-report.json")
    rep["dataset_id"] = dataset_id
    return rep


@app.post("/v1/datasets/{dataset_id}/column-mapping")
def submit_column_mapping(dataset_id: str, body: Dict[str, Any]):
    STATE["data_erased"] = False
    mappings = body.get("mappings", {})
    res = load_mock_json("datasets-column-mapping.json")
    res["dataset_id"] = dataset_id
    res["mapped_fields_count"] = len([v for v in mappings.values() if v]) or 18
    res["updated_at_ist"] = now_ist()
    return res


@app.get("/v1/overview/summary")
def overview_summary(period: str = Query("30d", pattern="^(7d|30d|90d|365d)$")):
    overview = load_mock_json("overview-summary.json")
    overview["period"] = period
    if STATE["data_erased"]:
        overview["daily_revenue_series"] = []
        overview["weekly_revenue_series"] = []
        overview["top_categories"] = []
        overview["best_performing_products"] = []
        return overview

    if period == "365d":
        ann = load_mock_json("annual-analytics-365d.json")
        s = ann["annual_summary"]
        overview["kpis"]["period_sales_inr"] = s["net_sales_inr"]
        overview["kpis"]["gross_profit_inr"] = s["gross_profit_inr"]
        overview["kpis"]["gross_margin_pct"] = s["gross_margin_pct"]
        overview["kpis"]["bills_count"] = s["total_bills_count"]
        overview["kpis"]["avg_bill_value_inr"] = round(s["net_sales_inr"] / max(1, s["total_bills_count"]))
        overview["kpis"]["sales_vs_previous_period_pct"] = s["yoy_sales_growth_pct"]
        overview["daily_revenue_series"] = [
            {
                "date_or_week": m["month_key"],
                "label": m["month_label"],
                "net_sales_inr": m["net_sales_inr"],
                "gross_profit_inr": m["gross_profit_inr"],
                "bills_count": m["bills_count"],
            }
            for m in ann["monthly_series"]
        ]
    else:
        ledger = load_mock_json("daily-ledger-90d.json")
        days = 7 if period == "7d" else 90 if period == "90d" else 30
        window = ledger[-days:]
        sales = sum(r["net_sales_inr"] for r in window)
        profit = sum(r["gross_profit_inr"] for r in window)
        bills = sum(r["bills_count"] for r in window)
        overview["kpis"]["period_sales_inr"] = sales
        overview["kpis"]["gross_profit_inr"] = profit
        overview["kpis"]["gross_margin_pct"] = round((profit / max(1, sales)) * 100, 1)
        overview["kpis"]["bills_count"] = bills
        overview["kpis"]["avg_bill_value_inr"] = round(sales / max(1, bills))
        overview["daily_revenue_series"] = [
            {
                "date_or_week": r["date"],
                "label": r["label"],
                "net_sales_inr": r["net_sales_inr"],
                "gross_profit_inr": r["gross_profit_inr"],
                "bills_count": r["bills_count"],
            }
            for r in window
        ]
    return overview


@app.get("/v1/overview/health")
def overview_health():
    return compute_business_health(
        load_mock_json("overview-summary.json"),
        load_mock_json("inventory-overview.json"),
        load_mock_json("profit-intelligence.json"),
    )


@app.get("/v1/inventory/overview")
def inventory_overview(
    filter: str = "all", category: str = "all", search: str = ""
):
    data = load_mock_json("inventory-overview.json")
    if STATE["data_erased"]:
        data["items"] = []
        data["expiring_batches"] = []
        return data

    exp_soon = {b["product_id"] for b in data["expiring_batches"] if b["status"] == "expiring_soon"}
    expired = {b["product_id"] for b in data["expiring_batches"] if b["status"] == "expired"}
    q = search.strip().lower()

    filtered = []
    for item in data["items"]:
        if category != "all" and item["category"] != category:
            continue
        if q and q not in item["name"].lower() and q not in item["sku"].lower() and q not in item["supplier_name"].lower():
            continue
        if filter == "stockout_risk" and item["status"] != "stockout_risk":
            continue
        if filter == "low_stock" and item["status"] not in ("low_stock", "stockout_risk"):
            continue
        if filter == "expiring" and item["product_id"] not in exp_soon:
            continue
        if filter == "expired" and item["product_id"] not in expired:
            continue
        if filter == "dead_stock" and item["status"] != "dead_stock":
            continue
        filtered.append(item)

    data["items"] = filtered
    return data


@app.get("/v1/forecast/demand")
def forecast_demand(horizon: str = "30d", category: str = "all"):
    data = load_mock_json("forecast-demand.json")
    if horizon == "30d":
        data["series"] = data.get("series_30d", data["series"])
    data["horizon"] = horizon
    data["category"] = category
    return data


@app.get("/v1/forecast/product/{product_id}")
def forecast_product(product_id: str, horizon: str = "7d"):
    inv = load_mock_json("inventory-overview.json")
    fc = load_mock_json("forecast-demand.json")
    prod = next((p for p in inv["items"] if p["product_id"] == product_id), None)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    return {
        "generated_at_ist": now_ist(),
        "product_id": prod["product_id"],
        "name": prod["name"],
        "category": prod["category"],
        "unit": prod["unit"],
        "current_stock": prod["current_stock"],
        "days_of_cover": prod["days_of_cover"],
        "reorder_point": prod["reorder_point"],
        "suggested_purchase_qty": prod["suggested_purchase_qty"],
        "accuracy": fc["accuracy"],
        "series": [],
        "top_recommendation": inv["top_recommendation"],
    }


@app.get("/v1/customers/intelligence")
def customers_intelligence():
    data = load_mock_json("customers-intelligence.json")
    if STATE["data_erased"]:
        data["segments"] = []
        data["high_value_customers"] = []
        data["basket_associations"] = []
    return data


@app.get("/v1/profit/intelligence")
def profit_intelligence(period: str = "30d"):
    data = load_mock_json("profit-intelligence.json")
    mult = 0.24 if period == "7d" else 2.95 if period == "90d" else 12.03 if period == "365d" else 1.0
    data["period"] = period
    for k in ("net_sales_inr", "cogs_inr", "discount_impact_inr", "return_impact_inr"):
        data["summary"][k] = round(data["summary"][k] * mult)
    data["summary"]["gross_profit_inr"] = data["summary"]["net_sales_inr"] - data["summary"]["cogs_inr"]
    return data


@app.post("/v1/profit/simulate")
def profit_simulate(body: SimulatorBody):
    return simulate_what_if_scenario(**body.model_dump())


@app.get("/v1/advisor/recommendations")
def advisor_recommendations():
    return STATE["advisor"]


@app.post("/v1/advisor/actions/{action_id}/respond")
def respond_action(action_id: str, body: RespondBody):
    status_map = {"accept": "accepted", "modify": "modified", "dismiss": "dismissed"}
    next_status = status_map.get(body.decision, "accepted")
    title = "Supermarket Recommendation"
    for rec in STATE["advisor"]["recommendations"]:
        if rec["action_id"] == action_id:
            rec["status"] = next_status
            title = rec["title"]
    record = {
        "decision_id": f"dec_{int(datetime.now(IST).timestamp())}",
        "action_id": action_id,
        "title": title,
        "decision": body.decision,
        "status": next_status,
        "note": body.note,
        "recorded_at_ist": now_ist(),
        "expected_impact_inr": None,
    }
    STATE["advisor"]["decision_log"].insert(0, record)
    return record


@app.post("/v1/ai/proxy")
async def ai_proxy(payload: Dict[str, Any]):
    """
    Server-side Gemini proxy reading GEMINI_API_KEYS from backend environment variables
    so live API keys never need to appear in frontend bundles.
    """
    keys = [
        k.strip()
        for k in (os.getenv("GEMINI_API_KEYS") or os.getenv("GEMINI_API_KEY") or "").split(",")
        if k.strip()
    ]
    if not keys:
        raise HTTPException(status_code=503, detail="GEMINI_API_KEYS not set on backend server.")

    prompt_text = str(payload.get("prompt", ""))
    schema = payload.get("schema")
    async with httpx.AsyncClient(timeout=25.0) as client:
        for idx, api_key in enumerate(keys):
            for model in ("gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-flash-lite-latest"):
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
                body: Dict[str, Any] = {"contents": [{"parts": [{"text": prompt_text}]}]}
                if schema:
                    body["generationConfig"] = {"responseMimeType": "application/json", "responseSchema": schema}
                r = await client.post(url, json=body)
                if r.status_code == 200:
                    data = r.json()
                    text = data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text")
                    if text:
                        return {"text": text, "model": model, "key_index": idx + 1}
    raise HTTPException(status_code=502, detail="All configured Gemini keys unavailable.")
