from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

IST = timezone(timedelta(hours=5, minutes=30))
MOCK_DIR = Path(__file__).resolve().parent.parent / "mock-data"


def now_ist() -> str:
    return datetime.now(IST).replace(microsecond=0).isoformat()


def load_mock_json(filename: str) -> Any:
    path = MOCK_DIR / filename
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def calculate_days_of_cover(current_stock: float, avg_daily_demand: float) -> float:
    if avg_daily_demand <= 0:
        return 999.0 if current_stock > 0 else 0.0
    return round(current_stock / avg_daily_demand, 1)


def calculate_reorder_point(
    avg_daily_demand: float, lead_time_days: int, safety_stock: float
) -> int:
    return max(0, round(avg_daily_demand * max(0, lead_time_days) + max(0.0, safety_stock)))


def calculate_suggested_po_qty(
    avg_daily_demand: float,
    lead_time_days: int,
    safety_stock: float,
    current_stock: float,
    stock_in_transit: float = 0.0,
    review_horizon_days: int = 7,
) -> int:
    rop = calculate_reorder_point(avg_daily_demand, lead_time_days, safety_stock)
    net_available = current_stock + max(0.0, stock_in_transit)
    if net_available > rop:
        return 0
    target_level = round(avg_daily_demand * (lead_time_days + review_horizon_days) + safety_stock)
    return max(0, int(target_level - net_available))


def compute_business_health(
    overview: Dict[str, Any],
    inventory: Dict[str, Any],
    profit: Dict[str, Any],
) -> Dict[str, Any]:
    kpis = overview.get("kpis", {})
    inv_sum = inventory.get("summary", {})
    prof_sum = profit.get("summary", {})

    sales_delta = float(kpis.get("sales_vs_previous_period_pct", 0.0))
    margin_pct = float(prof_sum.get("gross_margin_pct", kpis.get("gross_margin_pct", 0.0)))
    total_products = max(1, int(inv_sum.get("total_products", 90)))
    stockout_count = int(inv_sum.get("stockout_risk_count", 0))
    expired_count = int(inv_sum.get("expired_count", 0))
    expiring_count = int(inv_sum.get("approaching_expiry_count", 0))
    stock_val = max(1, int(inv_sum.get("total_stock_valuation_inr", 1)))
    dead_val = int(inv_sum.get("dead_stock_value_inr", 0))

    # Grounded component scores (0..100) derived strictly from measurable ratios
    rev_score = max(35, min(100, round(72 + sales_delta * 2.5)))
    margin_score = max(30, min(100, round(margin_pct * 3.8)))
    stockout_ratio = stockout_count / total_products
    inv_score = max(25, min(100, round(100 - stockout_ratio * 160)))
    expiry_penalty = expired_count * 10 + expiring_count * 2
    expiry_score = max(25, min(100, round(100 - expiry_penalty)))
    locked_ratio = dead_val / stock_val
    capital_score = max(30, min(100, round(100 - locked_ratio * 240)))

    composite = round(
        rev_score * 0.25
        + margin_score * 0.25
        + inv_score * 0.20
        + expiry_score * 0.15
        + capital_score * 0.15
    )
    status = (
        "Healthy" if composite >= 78 else "Needs Attention" if composite >= 60 else "At Risk"
    )
    return {
        "overall_score": composite,
        "status": status,
        "pillars": {
            "revenue_score": rev_score,
            "margin_score": margin_score,
            "inventory_score": inv_score,
            "expiry_score": expiry_score,
            "working_capital_score": capital_score,
        },
        "summary_metrics": {
            "period_sales_inr": int(kpis.get("period_sales_inr", 0)),
            "gross_profit_inr": int(prof_sum.get("gross_profit_inr", 0)),
            "gross_margin_pct": margin_pct,
            "stockout_risk_count": stockout_count,
            "expired_count": expired_count,
            "approaching_expiry_count": expiring_count,
            "dead_stock_value_inr": dead_val,
        },
    }


def simulate_what_if_scenario(
    base_sales_inr: int,
    base_cogs_inr: int,
    fixed_monthly_cost_inr: int,
    price_change_pct: float = 0.0,
    supplier_cost_change_pct: float = 0.0,
    demand_change_pct: float = 0.0,
    extra_discount_pct: float = 0.0,
) -> Dict[str, Any]:
    """
    Separates variable COGS + discounts from fixed monthly operating costs (rent, staff, chillers).
    Labeled explicitly as an illustrative estimate rather than an econometric forecast.
    """
    base_gross_profit = base_sales_inr - base_cogs_inr
    base_net_operating = base_gross_profit - fixed_monthly_cost_inr
    base_margin = round((base_gross_profit / max(1, base_sales_inr)) * 100, 1)

    vol_factor = max(0.2, 1.0 + demand_change_pct / 100.0)
    price_factor = max(0.5, (1.0 + price_change_pct / 100.0) * (1.0 - max(0.0, extra_discount_pct) / 100.0))
    cost_factor = max(0.5, 1.0 + supplier_cost_change_pct / 100.0)

    scen_sales = round(base_sales_inr * price_factor * vol_factor)
    scen_cogs = round(base_cogs_inr * cost_factor * vol_factor)
    scen_gross_profit = scen_sales - scen_cogs
    scen_net_operating = scen_gross_profit - fixed_monthly_cost_inr
    scen_margin = round((scen_gross_profit / max(1, scen_sales)) * 100, 1)

    return {
        "is_illustrative_estimate": True,
        "base_sales_inr": base_sales_inr,
        "base_gross_profit_inr": base_gross_profit,
        "base_net_operating_profit_inr": base_net_operating,
        "base_gross_margin_pct": base_margin,
        "scenario_sales_inr": scen_sales,
        "scenario_cogs_inr": scen_cogs,
        "fixed_cost_inr": fixed_monthly_cost_inr,
        "scenario_gross_profit_inr": scen_gross_profit,
        "scenario_net_operating_profit_inr": scen_net_operating,
        "scenario_gross_margin_pct": scen_margin,
        "profit_diff_inr": scen_net_operating - base_net_operating,
        "margin_diff_pct": round(scen_margin - base_margin, 1),
    }


def validate_and_parse_csv(csv_text: str, filename: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Preserves ALL rows in uploaded POS CSV exports without silently dropping malformed records,
    detects missing values, duplicates, negative prices/quantities, and suggests column mappings.
    """
    reader = csv.reader(io.StringIO(csv_text))
    rows = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows:
        raise ValueError("Uploaded CSV file is empty.")

    headers = [h.strip() for h in rows[0]]
    data_rows = rows[1:]
    row_count = len(data_rows)

    def guess(candidates: List[str]) -> str:
        for h in headers:
            hl = h.lower()
            if any(c in hl for c in candidates):
                return h
        return ""

    known_tokens = (
        "bill", "date", "time", "product", "sku", "barcode", "name", "cat",
        "unit", "qty", "quantity", "cost", "price", "disc", "ret", "stock",
        "sup", "lead", "batch", "exp", "customer",
    )
    unsupported = [
        {
            "column_name": h,
            "reason": "Extra POS column preserved safely in raw import; not used in numerical KPI formulas.",
        }
        for h in headers
        if not any(tok in h.lower() for tok in known_tokens)
    ]

    sample_rows = []
    for r in data_rows[:5]:
        sample_rows.append({headers[i]: (r[i].strip() if i < len(r) else "") for i in range(len(headers))})

    # Inspect every row for data quality checks (never drop rows)
    bill_col = headers.index(guess(["bill"])) if guess(["bill"]) in headers else -1
    qty_col = headers.index(guess(["qty", "quantity"])) if guess(["qty", "quantity"]) in headers else -1
    price_col = headers.index(guess(["selling", "price"])) if guess(["selling", "price"]) in headers else -1
    cost_col = headers.index(guess(["cost"])) if guess(["cost"]) in headers else -1
    date_col = headers.index(guess(["date", "time"])) if guess(["date", "time"]) in headers else -1

    missing_required_rows = 0
    negative_value_rows = 0
    duplicate_bill_sku_rows = 0
    seen_pairs = set()
    dates: List[str] = []

    for r in data_rows:
        if any(idx >= len(r) or not r[idx].strip() for idx in (bill_col, qty_col, price_col) if idx >= 0):
            missing_required_rows += 1
        for idx in (qty_col, price_col, cost_col):
            if idx >= 0 and idx < len(r) and r[idx].strip():
                try:
                    if float(r[idx]) < 0:
                        negative_value_rows += 1
                        break
                except ValueError:
                    negative_value_rows += 1
                    break
        if bill_col >= 0 and bill_col < len(r):
            sku_token = r[2] if len(r) > 2 else ""
            pair = (r[bill_col].strip(), sku_token.strip())
            if pair in seen_pairs and pair[0]:
                duplicate_bill_sku_rows += 1
            seen_pairs.add(pair)
        if date_col >= 0 and date_col < len(r) and r[date_col].strip():
            dates.append(r[date_col].strip()[:10])

    penalty = min(55, missing_required_rows * 4 + negative_value_rows * 5 + duplicate_bill_sku_rows * 2)
    score = max(35, 100 - penalty)
    status = "good" if score >= 80 else "warning" if score >= 60 else "poor"
    dataset_id = f"ds_csv_{int(datetime.now(IST).timestamp())}"

    upload_res = {
        "dataset_id": dataset_id,
        "filename": filename,
        "source_type": "csv",
        "is_synthetic_demo": False,
        "row_count": row_count,
        "product_count": max(1, len({r[min(2, len(r) - 1)] for r in data_rows})),
        "categories_detected": ["Uploaded Supermarket Categories"],
        "detected_columns": headers,
        "suggested_mapping": {
            "bill_id": guess(["bill"]),
            "sale_datetime": guess(["date", "time"]),
            "product_id": guess(["product_id"]),
            "sku": guess(["sku", "barcode"]),
            "product_name": guess(["product_name", "name"]),
            "category": guess(["cat"]),
            "unit": guess(["unit"]),
            "quantity": guess(["qty", "quantity"]),
            "purchase_cost_inr": guess(["cost"]),
            "unit_selling_price_inr": guess(["selling", "price"]),
            "discount_inr": guess(["disc"]),
            "return_quantity": guess(["ret"]),
            "current_stock": guess(["stock"]),
            "supplier": guess(["sup"]),
            "lead_time_days": guess(["lead"]),
            "batch_no": guess(["batch"]),
            "expiry_date": guess(["exp"]),
            "customer_id": guess(["cust"]),
        },
        "unsupported_fields": unsupported,
        "sample_rows": sample_rows,
        "uploaded_at_ist": now_ist(),
    }

    dates_sorted = sorted(d for d in dates if len(d) == 10)
    quality_res = {
        "dataset_id": dataset_id,
        "is_synthetic_demo": False,
        "overall_score": score,
        "status": status,
        "summary_message": (
            f"Validated {row_count} uploaded rows with all records preserved (zero silent drops). "
            f"Found {missing_required_rows} rows with missing required fields and {negative_value_rows} rows with invalid numbers."
        ),
        "row_count": row_count,
        "preserved_records_count": row_count,
        "product_count": upload_res["product_count"],
        "date_range": {
            "start_date": dates_sorted[0] if dates_sorted else "2026-10-01",
            "end_date": dates_sorted[-1] if dates_sorted else "2026-12-29",
        },
        "checks": [
            {
                "check_id": "chk_missing",
                "label": "Required Columns & Missing Values",
                "status": "pass" if missing_required_rows == 0 else "warn",
                "affected_rows": missing_required_rows,
                "details": f"{missing_required_rows} rows missing bill ID, quantity, or selling price (preserved for review).",
            },
            {
                "check_id": "chk_numeric",
                "label": "Non-Negative Numeric Validation",
                "status": "pass" if negative_value_rows == 0 else "warn",
                "affected_rows": negative_value_rows,
                "details": f"{negative_value_rows} rows flagged for negative/non-numeric cost, price, or quantity.",
            },
            {
                "check_id": "chk_dup",
                "label": "Duplicate Bill + SKU Detection",
                "status": "pass" if duplicate_bill_sku_rows == 0 else "warn",
                "affected_rows": duplicate_bill_sku_rows,
                "details": f"{duplicate_bill_sku_rows} potential duplicate line items detected.",
            },
        ],
        "unsupported_fields": unsupported,
        "warnings": (
            ["Some rows contain missing or invalid numeric values; review mappings before finalizing."]
            if score < 80
            else []
        ),
    }
    return upload_res, quality_res
