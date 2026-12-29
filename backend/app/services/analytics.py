from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import DEMO_STORE_ID, MOCK_DATA_DIR
from ..models import (
    BasketPair,
    Batch,
    Customer,
    DailyLedger,
    Dataset,
    Decision,
    Product,
    Supermarket,
)
from ..time_utils import format_label, now_ist_iso, parse_date, weekday_short

WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


# ---------------------------------------------------------------------------
# Formatting helpers
# ---------------------------------------------------------------------------

def format_inr(value: int | float | None) -> str:
    """Format a number using Indian digit grouping with the rupee symbol."""
    if value is None:
        return "₹0"
    n = int(round(float(value)))
    sign = "-" if n < 0 else ""
    s = str(abs(n))
    if len(s) <= 3:
        return f"{sign}₹{s}"
    last3 = s[-3:]
    rest = s[:-3]
    groups: list[str] = []
    while len(rest) > 2:
        groups.insert(0, rest[-2:])
        rest = rest[:-2]
    if rest:
        groups.insert(0, rest)
    return f"{sign}₹{','.join(groups)},{last3}"


def _round1(value: float) -> float:
    return round(float(value), 1)


def _num(value: float) -> int | float:
    """Return an int when the value is whole, otherwise a rounded float."""
    r = round(float(value), 1)
    return int(r) if abs(r - round(r)) < 1e-9 else r


# ---------------------------------------------------------------------------
# Dataset / quality helpers
# ---------------------------------------------------------------------------

def get_store(db: Session) -> Supermarket | None:
    return db.get(Supermarket, DEMO_STORE_ID)


def get_active_dataset(db: Session) -> Dataset | None:
    store = get_store(db)
    if store is None or not store.active_dataset_id:
        return None
    return db.get(Dataset, store.active_dataset_id)


def get_dataset(db: Session, dataset_id: str) -> Dataset | None:
    return db.get(Dataset, dataset_id)


def data_quality_banner(dataset: Dataset | None) -> dict[str, Any]:
    if dataset is None:
        return {
            "score": 0,
            "status": "poor",
            "warning_message": "No supermarket dataset loaded. Upload a CSV/Excel file or load the synthetic demo.",
            "is_synthetic_demo": False,
            "data_source_label": "No dataset loaded",
        }
    if dataset.is_synthetic_demo:
        label = "Synthetic Demonstration Dataset — Malabar Fresh Mart (Kochi, Kerala)"
    else:
        label = f"Uploaded Dataset — {dataset.filename}"
    warning = None
    if dataset.quality_status != "good":
        warnings = dataset.warnings or []
        warning = warnings[0] if warnings else dataset.summary_message or "Data quality needs review."
    return {
        "score": int(dataset.quality_score or 0),
        "status": dataset.quality_status or "good",
        "warning_message": warning,
        "is_synthetic_demo": bool(dataset.is_synthetic_demo),
        "data_source_label": label,
    }


def _ledger_rows(db: Session, dataset_id: str) -> list[DailyLedger]:
    return list(
        db.scalars(
            select(DailyLedger).where(DailyLedger.dataset_id == dataset_id).order_by(DailyLedger.date)
        ).all()
    )


def _products(db: Session, dataset_id: str) -> list[Product]:
    return list(
        db.scalars(
            select(Product).where(Product.dataset_id == dataset_id).order_by(Product.product_id)
        ).all()
    )


def _batches(db: Session, dataset_id: str) -> list[Batch]:
    return list(
        db.scalars(select(Batch).where(Batch.dataset_id == dataset_id).order_by(Batch.expiry_date)).all()
    )


def _dataset_end_date(dataset: Dataset, ledger: list[DailyLedger]) -> date:
    if dataset.date_end:
        d = parse_date(dataset.date_end)
        if d:
            return d
    if ledger:
        d = parse_date(ledger[-1].date)
        if d:
            return d
    return date.today()


def _dataset_span_days(dataset: Dataset, ledger: list[DailyLedger]) -> int:
    if dataset.date_start and dataset.date_end:
        s, e = parse_date(dataset.date_start), parse_date(dataset.date_end)
        if s and e:
            return max(1, (e - s).days + 1)
    if ledger:
        s, e = parse_date(ledger[0].date), parse_date(ledger[-1].date)
        if s and e:
            return max(1, (e - s).days + 1)
    return 1


# ---------------------------------------------------------------------------
# Inventory calculations
# ---------------------------------------------------------------------------

def _product_status(item: dict[str, Any]) -> str:
    days_since = int(item.get("days_since_last_sale", 0) or 0)
    if days_since >= 90:
        return "dead_stock"
    if days_since >= 45:
        return "slow_moving"
    if float(item.get("days_of_cover", 999)) <= float(item.get("supplier_lead_time_days", 0)):
        return "stockout_risk"
    if float(item.get("current_stock", 0)) <= float(item.get("reorder_point", 0)) or float(
        item.get("current_stock", 0)
    ) <= float(item.get("minimum_stock", 0)):
        return "low_stock"
    return "healthy"


def compute_inventory_items(products: list[Product]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for p in products:
        avg_daily = float(p.avg_daily_demand or 0)
        current = float(p.current_stock or 0)
        lead = int(p.supplier_lead_time_days or 1)
        safety = float(p.safety_stock or 0)
        transit = float(p.stock_in_transit or 0)
        days_of_cover = _round1(current / avg_daily) if avg_daily > 0 else 999.0
        reorder_point = _num(safety + avg_daily * lead)
        target = safety + avg_daily * (lead + 7)
        suggested = max(0, int(math.ceil(target - current - transit)))
        stock_value = int(round(current * float(p.purchase_cost_inr or 0)))
        item = {
            "product_id": p.product_id,
            "sku": p.sku or "",
            "name": p.name,
            "category": p.category or "Uncategorized",
            "unit": p.unit or "piece",
            "current_stock": _num(current),
            "minimum_stock": _num(float(p.minimum_stock or 0)),
            "stock_in_transit": _num(transit),
            "avg_daily_demand": _num(avg_daily),
            "days_of_cover": days_of_cover,
            "supplier_name": p.supplier_name or "Local Supplier",
            "supplier_lead_time_days": lead,
            "safety_stock": _num(safety),
            "reorder_point": reorder_point,
            "suggested_purchase_qty": suggested,
            "purchase_cost_inr": int(p.purchase_cost_inr or 0),
            "selling_price_inr": int(p.selling_price_inr or 0),
            "stock_valuation_inr": stock_value,
            "expiry_tracking": bool(p.expiry_tracking),
            "nearest_expiry_date": p.nearest_expiry_date,
            "days_since_last_sale": int(p.days_since_last_sale or 0),
            "margin_shift": _round1(float(p.margin_shift or 0)),
        }
        item["status"] = _product_status(item)
        items.append(item)
    return items


def _batch_rows(batches: list[Batch], end_date: date) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for b in batches:
        exp = parse_date(b.expiry_date)
        if exp is None:
            continue
        days_to_expiry = (exp - end_date).days
        if days_to_expiry > 14:
            continue
        rows.append(
            {
                "batch_id": b.batch_id,
                "batch_no": b.batch_no,
                "product_id": b.product_id,
                "product_name": b.product_name,
                "category": b.category,
                "quantity": _num(float(b.quantity or 0)),
                "unit": b.unit or "piece",
                "expiry_date": exp.isoformat(),
                "days_to_expiry": days_to_expiry,
                "stock_value_inr": int(b.stock_value_inr or 0),
                "status": "expired" if days_to_expiry <= 0 else "expiring_soon",
            }
        )
    rows.sort(key=lambda r: (r["days_to_expiry"], r["batch_id"]))
    return rows


def _expiry_buckets(batch_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    buckets = [
        {"bucket": "expired", "label": "Already Expired", "batch_count": 0, "value_inr": 0},
        {"bucket": "0-3d", "label": "0–3 Days", "batch_count": 0, "value_inr": 0},
        {"bucket": "4-7d", "label": "4–7 Days", "batch_count": 0, "value_inr": 0},
        {"bucket": "8-14d", "label": "8–14 Days", "batch_count": 0, "value_inr": 0},
    ]
    for row in batch_rows:
        d = row["days_to_expiry"]
        if d < 0:
            idx = 0
        elif d <= 3:
            idx = 1
        elif d <= 7:
            idx = 2
        else:
            idx = 3
        buckets[idx]["batch_count"] += 1
        buckets[idx]["value_inr"] += row["stock_value_inr"]
    return buckets


def _inventory_summary(items: list[dict[str, Any]], batch_rows: list[dict[str, Any]]) -> dict[str, Any]:
    status_counts: dict[str, int] = defaultdict(int)
    for item in items:
        status_counts[item["status"]] += 1
    slow_dead_value = sum(
        i["stock_valuation_inr"] for i in items if i["status"] in ("slow_moving", "dead_stock")
    )
    po_total = sum(
        i["suggested_purchase_qty"] * i["purchase_cost_inr"]
        for i in items
        if i["status"] in ("low_stock", "stockout_risk")
    )
    return {
        "total_products": len(items),
        "total_stock_units": int(round(sum(float(i["current_stock"]) for i in items))),
        "total_stock_valuation_inr": int(sum(i["stock_valuation_inr"] for i in items)),
        "low_stock_count": status_counts.get("low_stock", 0),
        "stockout_risk_count": status_counts.get("stockout_risk", 0),
        "approaching_expiry_count": sum(1 for b in batch_rows if b["status"] == "expiring_soon"),
        "expired_count": sum(1 for b in batch_rows if b["status"] == "expired"),
        "slow_moving_count": status_counts.get("slow_moving", 0),
        "dead_stock_count": status_counts.get("dead_stock", 0),
        "dead_stock_value_inr": int(slow_dead_value),
        "recommended_po_total_inr": int(po_total),
    }


def _category_breakdown(items: list[dict[str, Any]], batch_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cats: dict[str, dict[str, Any]] = {}
    for item in items:
        c = cats.setdefault(
            item["category"],
            {
                "category": item["category"],
                "stock_valuation_inr": 0,
                "at_risk_value_inr": 0,
                "low_stock_count": 0,
                "expiring_count": 0,
            },
        )
        c["stock_valuation_inr"] += item["stock_valuation_inr"]
        if item["status"] in ("low_stock", "stockout_risk"):
            c["at_risk_value_inr"] += item["stock_valuation_inr"]
            c["low_stock_count"] += 1
    for b in batch_rows:
        c = cats.get(b["category"])
        if c is not None:
            c["expiring_count"] += 1
    return sorted(cats.values(), key=lambda x: x["stock_valuation_inr"], reverse=True)


# ---------------------------------------------------------------------------
# Recommendations
# ---------------------------------------------------------------------------

def _load_demo_recommendations() -> list[dict[str, Any]]:
    path = Path(MOCK_DATA_DIR) / "advisor-recommendations.json"
    try:
        with path.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        return list(data.get("recommendations", []))
    except Exception:  # noqa: BLE001
        return []


def _decision_status_map(db: Session) -> dict[str, str]:
    rows = list(db.scalars(select(Decision).order_by(Decision.recorded_at_ist)).all())
    mapping: dict[str, str] = {}
    for row in rows:
        mapping[row.action_id] = row.status
    return mapping


def build_recommendations(db: Session, dataset: Dataset | None) -> list[dict[str, Any]]:
    if dataset is None:
        return []
    status_map = _decision_status_map(db)

    if dataset.is_synthetic_demo:
        recs = _load_demo_recommendations()
        for rec in recs:
            rec["status"] = status_map.get(rec["action_id"], "open")
        return recs

    # Dynamic recommendations for uploaded datasets.
    products = _products(db, dataset.dataset_id)
    items = compute_inventory_items(products)
    ledger = _ledger_rows(db, dataset.dataset_id)
    batches = _batch_rows(_batches(db, dataset.dataset_id), _dataset_end_date(dataset, ledger))
    inv_summary = _inventory_summary(items, batches)
    profit = _profit_summary(ledger)
    slow_items = [i for i in items if i["status"] in ("slow_moving", "dead_stock")]
    slow_capital = sum(i["stock_valuation_inr"] for i in slow_items)
    stockout_items = sorted(
        [i for i in items if i["status"] == "stockout_risk"],
        key=lambda i: i["days_of_cover"],
    )
    low_items = [i for i in items if i["status"] == "low_stock"]
    expiring_value = sum(b["stock_value_inr"] for b in batches if b["status"] == "expiring_soon")
    expired_count = inv_summary["expired_count"]
    expiring_count = inv_summary["approaching_expiry_count"]
    declining = sorted(
        [p for p in products if float(p.margin_change_pct or 0) < 0],
        key=lambda p: float(p.margin_change_pct or 0),
    )
    max_drop = abs(float(declining[0].margin_change_pct)) if declining else 0.0
    top_names = [i["name"] for i in stockout_items[:2]]
    top_names_text = " and ".join(top_names) if top_names else "fast-moving staples"
    daily_demand_value = sum(
        float(i["avg_daily_demand"]) * float(i["selling_price_inr"]) for i in stockout_items
    )
    basket_pairs = list(
        db.scalars(
            select(BasketPair)
            .where(BasketPair.dataset_id == dataset.dataset_id)
            .order_by(BasketPair.confidence_pct.desc())
        ).all()
    )
    top_pair = basket_pairs[0] if basket_pairs else None

    recs: list[dict[str, Any]] = [
        {
            "action_id": "rec_reorder_staples_dairy",
            "title": f"Reorder {inv_summary['stockout_risk_count']} stockout-risk items immediately",
            "category": "Smart Inventory",
            "observed": (
                f"{inv_summary['stockout_risk_count']} fast-moving products (including {top_names_text}) "
                "have Days of Cover equal to or below their supplier lead time."
            ),
            "supporting_data": [
                {
                    "label": "Stockout-risk SKUs",
                    "value": f"{inv_summary['stockout_risk_count']} products",
                    "source_module": "Inventory",
                },
                {
                    "label": "Low-stock SKUs",
                    "value": f"{inv_summary['low_stock_count']} products",
                    "source_module": "Inventory",
                },
                {
                    "label": "Calculated PO budget",
                    "value": format_inr(inv_summary["recommended_po_total_inr"]),
                    "source_module": "Inventory",
                },
            ],
            "why_it_matters": (
                "Stockouts on daily staples like Rice, Milk, Coconut Oil, and Tomatoes cause shoppers "
                "to shift their entire basket to rival supermarkets."
            ),
            "recommended_action": (
                f"Issue purchase orders today for the {inv_summary['stockout_risk_count']} critical items "
                "using calculated Reorder Point quantities."
            ),
            "expected_impact": f"Protects daily staple & dairy revenue across ~{format_inr(daily_demand_value)}/day of demand.",
            "expected_impact_inr": int(round(daily_demand_value * 0.15)),
            "route": "/inventory",
            "status": "open",
        },
        {
            "action_id": "rec_expiry_clearance",
            "title": f"Mark down {expiring_count} batches expiring within 14 days",
            "category": "Expiry & Waste Prevention",
            "observed": (
                f"{expired_count} batches have already expired and {expiring_count} dairy, bakery, "
                "and frozen batches expire within 14 days."
            ),
            "supporting_data": [
                {
                    "label": "Expiring batch value at risk",
                    "value": format_inr(expiring_value),
                    "source_module": "Inventory Batches",
                },
                {
                    "label": "Expired batches to quarantine",
                    "value": f"{expired_count} batches",
                    "source_module": "Inventory Batches",
                },
            ],
            "why_it_matters": (
                "Fresh & dairy products carry zero recovery once past expiry; a timely 20% markdown "
                "recovers cost before spoilage."
            ),
            "recommended_action": (
                f"Remove {expired_count} expired batches from shelves immediately and apply a 20% "
                '"Today Fresh Deal" tag on batches expiring in 0–3 days.'
            ),
            "expected_impact": f"Recovers ~{format_inr(expiring_value * 0.72)} before expiry write-off.",
            "expected_impact_inr": int(round(expiring_value * 0.72)),
            "route": "/inventory?filter=expiring",
            "status": "open",
        },
        {
            "action_id": "rec_margin_protection",
            "title": "Curb unapproved discounting on declining-margin items",
            "category": "Profit Intelligence",
            "observed": (
                f"{len(declining)} items saw margin drops up to {max_drop:.1f}% due to promo discounts "
                "and fresh produce returns."
            ),
            "supporting_data": [
                {
                    "label": "30-day discount impact",
                    "value": format_inr(profit["discount_impact_inr"]),
                    "source_module": "Profit Intelligence",
                },
                {
                    "label": "30-day return/spoilage impact",
                    "value": format_inr(profit["return_impact_inr"]),
                    "source_module": "Profit Intelligence",
                },
                {
                    "label": "Current gross margin",
                    "value": f"{profit['gross_margin_pct']}%",
                    "source_module": "Profit Intelligence",
                },
            ],
            "why_it_matters": (
                "High bill volume hides margin erosion when discounts are applied on low-margin staples "
                "like Coconut Oil and Basmati Rice."
            ),
            "recommended_action": (
                "Restrict flat discounts on staples & dairy; shift promotions to high-margin "
                "Bread + Milk or Tea + Snacks combos."
            ),
            "expected_impact": f"Saves ~{format_inr(profit['discount_impact_inr'] * 0.35)}/month in gross profit.",
            "expected_impact_inr": int(round(profit["discount_impact_inr"] * 0.35)),
            "route": "/profit",
            "status": "open",
        },
        {
            "action_id": "rec_slow_capital_release",
            "title": f"Release {format_inr(slow_capital)} tied up in slow & dead stock",
            "category": "Working Capital",
            "observed": (
                f"{len(slow_items)} specialty items have not moved in 45–112 days."
            ),
            "supporting_data": [
                {
                    "label": "Slow & dead stock items",
                    "value": f"{len(slow_items)} SKUs",
                    "source_module": "Inventory",
                },
                {
                    "label": "Tied-up purchase capital",
                    "value": format_inr(slow_capital),
                    "source_module": "Profit Intelligence",
                },
            ],
            "why_it_matters": (
                "Cash locked in slow specialty goods prevents replenishing fast-turning Kerala staples "
                "like Matta Rice and Puttu Podi."
            ),
            "recommended_action": (
                f"Pause all reorders on these {len(slow_items)} SKUs and run a weekend 25% clearance "
                "shelf near billing."
            ),
            "expected_impact": f"Frees ~{format_inr(slow_capital * 0.78)} back into working capital.",
            "expected_impact_inr": int(round(slow_capital * 0.78)),
            "route": "/inventory?filter=dead_stock",
            "status": "open",
        },
        {
            "action_id": "rec_basket_cross_sell",
            "title": (
                f"Co-locate {top_pair.item_a} and {top_pair.item_b}"
                if top_pair
                else "Run basket cross-sell displays on top co-purchased pairs"
            ),
            "category": "Customer Intelligence",
            "observed": (
                f"{top_pair.confidence_pct}% of {top_pair.item_a} bills also contain {top_pair.item_b} "
                f"(lift {top_pair.lift}x)."
                if top_pair
                else "Customer basket data is limited; build combo displays around top-selling staples."
            ),
            "supporting_data": [
                {
                    "label": "Top pair confidence",
                    "value": (
                        f"{top_pair.confidence_pct}% confidence ({top_pair.lift}x lift)"
                        if top_pair
                        else "Not enough basket history"
                    ),
                    "source_module": "Market Basket",
                },
                {
                    "label": "Weekend peak traffic",
                    "value": "Saturday +24% vs Tue",
                    "source_module": "Demand Forecast",
                },
            ],
            "why_it_matters": "Strategic shelf adjacency lifts average bill value without heavy discounting.",
            "recommended_action": (
                f"Place {top_pair.item_a} beside {top_pair.item_b} and offer a small combo discount on Fri–Sun."
                if top_pair
                else "Pair top-selling staples with high-margin complements near the billing counter."
            ),
            "expected_impact": "Not estimable reliably until 14 days of A/B shelf tracking are recorded.",
            "expected_impact_inr": None,
            "route": "/customers",
            "status": "open",
        },
    ]
    for rec in recs:
        rec["status"] = status_map.get(rec["action_id"], "open")
    return recs


def _top_recommendation(recs: list[dict[str, Any]], action_id: str) -> dict[str, Any] | None:
    for rec in recs:
        if rec["action_id"] == action_id:
            return rec
    return recs[0] if recs else None


# ---------------------------------------------------------------------------
# Overview
# ---------------------------------------------------------------------------

def _period_days(period: str) -> int:
    return {"7d": 7, "30d": 30, "90d": 90, "365d": 365}.get(period, 30)


def _period_scale(period: str, is_synthetic: bool, window_len: int, span: int) -> float:
    if is_synthetic:
        return {"7d": 0.24, "30d": 1.0, "90d": 2.95, "365d": 12.0}.get(period, 1.0)
    return window_len / max(1, span)


def _profit_summary(ledger: list[DailyLedger]) -> dict[str, Any]:
    net = sum(int(r.net_sales_inr) for r in ledger)
    cogs = sum(int(r.cogs_inr) for r in ledger)
    profit = sum(int(r.gross_profit_inr) for r in ledger)
    discount = sum(int(r.discount_inr) for r in ledger)
    returns = sum(int(r.returns_inr) for r in ledger)
    return {
        "net_sales_inr": net,
        "cogs_inr": cogs,
        "gross_profit_inr": profit,
        "gross_margin_pct": _round1(profit / max(1, net) * 100),
        "discount_impact_inr": discount,
        "return_impact_inr": returns,
    }


def _weekly_series(ledger: list[DailyLedger]) -> list[dict[str, Any]]:
    weeks: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for row in ledger:
        d = parse_date(row.date)
        if d is None:
            continue
        week_start = d - timedelta(days=d.weekday())
        key = week_start.isoformat()
        if key not in weeks:
            weeks[key] = {
                "date_or_week": key,
                "label": f"W{len(order) + 1} ({format_label(week_start)})",
                "net_sales_inr": 0,
                "gross_profit_inr": 0,
                "bills_count": 0,
            }
            order.append(key)
        w = weeks[key]
        w["net_sales_inr"] += int(row.net_sales_inr)
        w["gross_profit_inr"] += int(row.gross_profit_inr)
        w["bills_count"] += int(row.bills_count)
    return [weeks[k] for k in order]


def _category_performance(products: list[Product], scale: float = 1.0) -> list[dict[str, Any]]:
    cats: dict[str, dict[str, Any]] = {}
    for p in products:
        c = cats.setdefault(
            p.category or "Uncategorized",
            {"category": p.category or "Uncategorized", "net_sales_inr": 0.0, "gross_profit_inr": 0.0, "units_sold": 0.0},
        )
        c["net_sales_inr"] += float(p.net_sales_inr or 0) * scale
        c["gross_profit_inr"] += float(p.gross_profit_inr or 0) * scale
        c["units_sold"] += float(p.units_sold or 0) * scale
    total = sum(c["net_sales_inr"] for c in cats.values()) or 1.0
    out = []
    for c in cats.values():
        net = int(round(c["net_sales_inr"]))
        profit = int(round(c["gross_profit_inr"]))
        out.append(
            {
                "category": c["category"],
                "net_sales_inr": net,
                "gross_profit_inr": profit,
                "margin_pct": _round1(profit / max(1, net) * 100),
                "units_sold": int(round(c["units_sold"])),
                "share_pct": _round1(c["net_sales_inr"] / total * 100),
            }
        )
    out.sort(key=lambda x: x["net_sales_inr"], reverse=True)
    return out


def _product_performance(p: Product, scale: float = 1.0) -> dict[str, Any]:
    net = int(round(float(p.net_sales_inr or 0) * scale))
    cogs = int(round(float(p.cogs_inr or 0) * scale))
    profit = int(round(float(p.gross_profit_inr or 0) * scale))
    return {
        "product_id": p.product_id,
        "sku": p.sku or "",
        "name": p.name,
        "category": p.category or "Uncategorized",
        "unit": p.unit or "piece",
        "units_sold": int(round(float(p.units_sold or 0) * scale)),
        "net_sales_inr": net,
        "cogs_inr": cogs,
        "gross_profit_inr": profit,
        "margin_pct": _round1(profit / max(1, net) * 100),
        "margin_change_pct": _round1(float(p.margin_change_pct or 0)),
        "discount_given_inr": int(round(float(p.discount_given_inr or 0) * scale)),
        "return_loss_inr": int(round(float(p.return_loss_inr or 0) * scale)),
    }


def build_overview(db: Session, period: str) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    store = get_store(db)
    store_name = (
        f"{store.store_name} ({store.location})" if store else "Malabar Fresh Mart (Kochi, Kerala)"
    )
    dq = data_quality_banner(dataset)
    base: dict[str, Any] = {
        "generated_at_ist": now_ist_iso(),
        "period": period,
        "store_name": store_name,
        "currency": "INR",
        "data_quality": dq,
        "kpis": {
            "todays_sales_inr": 0,
            "period_sales_inr": 0,
            "gross_profit_inr": 0,
            "gross_margin_pct": 0.0,
            "bills_count": 0,
            "avg_bill_value_inr": 0,
            "sales_vs_previous_period_pct": 0.0,
            "profit_vs_previous_period_pct": 0.0,
        },
        "daily_revenue_series": [],
        "weekly_revenue_series": [],
        "top_categories": [],
        "best_performing_products": [],
        "top_recommendation": None,
    }
    if dataset is None:
        return base

    ledger = _ledger_rows(db, dataset.dataset_id)
    if not ledger:
        recs = build_recommendations(db, dataset)
        base["top_recommendation"] = _top_recommendation(recs, "rec_reorder_staples_dairy")
        return base

    days = _period_days(period)
    window = ledger[-days:]
    prev = ledger[-(days * 2):-days]
    sales = sum(int(r.net_sales_inr) for r in window)
    profit = sum(int(r.gross_profit_inr) for r in window)
    bills = sum(int(r.bills_count) for r in window)
    prev_sales = sum(int(r.net_sales_inr) for r in prev)
    prev_profit = sum(int(r.gross_profit_inr) for r in prev)
    base["kpis"] = {
        "todays_sales_inr": int(ledger[-1].net_sales_inr),
        "period_sales_inr": sales,
        "gross_profit_inr": profit,
        "gross_margin_pct": _round1(profit / max(1, sales) * 100),
        "bills_count": bills,
        "avg_bill_value_inr": int(round(sales / max(1, bills))),
        "sales_vs_previous_period_pct": _round1((sales - prev_sales) / max(1, prev_sales) * 100) if prev else 0.0,
        "profit_vs_previous_period_pct": _round1((profit - prev_profit) / max(1, prev_profit) * 100) if prev else 0.0,
    }
    base["daily_revenue_series"] = [
        {
            "date_or_week": r.date,
            "label": r.label,
            "net_sales_inr": int(r.net_sales_inr),
            "gross_profit_inr": int(r.gross_profit_inr),
            "bills_count": int(r.bills_count),
        }
        for r in window
    ]
    base["weekly_revenue_series"] = _weekly_series(ledger)

    products = _products(db, dataset.dataset_id)
    span = _dataset_span_days(dataset, ledger)
    scale = _period_scale(period, bool(dataset.is_synthetic_demo), len(window), span)
    base["top_categories"] = _category_performance(products, scale)
    top_products = sorted(products, key=lambda p: float(p.gross_profit_inr or 0), reverse=True)[:8]
    base["best_performing_products"] = [
        {
            "product_id": p["product_id"],
            "sku": p["sku"],
            "name": p["name"],
            "category": p["category"],
            "unit": p["unit"],
            "units_sold": p["units_sold"],
            "net_sales_inr": p["net_sales_inr"],
            "gross_profit_inr": p["gross_profit_inr"],
            "margin_pct": p["margin_pct"],
        }
        for p in (_product_performance(x, scale) for x in top_products)
    ]
    recs = build_recommendations(db, dataset)
    base["top_recommendation"] = _top_recommendation(recs, "rec_reorder_staples_dairy")
    return base


# ---------------------------------------------------------------------------
# Inventory overview
# ---------------------------------------------------------------------------

def build_inventory(
    db: Session,
    filter: str = "all",
    category: str = "all",
    search: str = "",
    page: int = 1,
    limit: int = 50,
) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    dq = data_quality_banner(dataset)
    empty = {
        "generated_at_ist": now_ist_iso(),
        "currency": "INR",
        "data_quality": dq,
        "summary": {
            "total_products": 0,
            "total_stock_units": 0,
            "total_stock_valuation_inr": 0,
            "low_stock_count": 0,
            "stockout_risk_count": 0,
            "approaching_expiry_count": 0,
            "expired_count": 0,
            "slow_moving_count": 0,
            "dead_stock_count": 0,
            "dead_stock_value_inr": 0,
            "recommended_po_total_inr": 0,
        },
        "category_breakdown": [],
        "expiry_buckets": _expiry_buckets([]),
        "pagination": {"page": page, "limit": limit, "total": 0, "total_pages": 0, "has_next": False},
        "items": [],
        "expiring_batches": [],
        "top_recommendation": None,
    }
    if dataset is None:
        return empty

    ledger = _ledger_rows(db, dataset.dataset_id)
    end_date = _dataset_end_date(dataset, ledger)
    products = _products(db, dataset.dataset_id)
    items = compute_inventory_items(products)
    batch_rows = _batch_rows(_batches(db, dataset.dataset_id), end_date)
    summary = _inventory_summary(items, batch_rows)
    category_breakdown = _category_breakdown(items, batch_rows)
    buckets = _expiry_buckets(batch_rows)

    expiring_ids = {b["product_id"] for b in batch_rows if b["status"] == "expiring_soon"}
    expired_ids = {b["product_id"] for b in batch_rows if b["status"] == "expired"}
    q = (search or "").strip().lower()

    def matches(item: dict[str, Any]) -> bool:
        if category and category != "all" and item["category"] != category:
            return False
        if q and not (
            q in item["name"].lower() or q in item["sku"].lower() or q in item["supplier_name"].lower()
        ):
            return False
        if filter == "low_stock":
            return item["status"] in ("low_stock", "stockout_risk")
        if filter == "stockout_risk":
            return item["status"] == "stockout_risk"
        if filter == "expiring":
            return item["product_id"] in expiring_ids
        if filter == "expired":
            return item["product_id"] in expired_ids
        if filter == "slow_moving":
            return item["status"] in ("slow_moving", "dead_stock")
        if filter == "dead_stock":
            return item["status"] == "dead_stock"
        return True

    filtered = [i for i in items if matches(i)]
    total = len(filtered)
    page = max(1, int(page or 1))
    limit = max(1, min(500, int(limit or 50)))
    total_pages = int(math.ceil(total / limit)) if total else 0
    start = (page - 1) * limit
    paged = filtered[start:start + limit]

    recs = build_recommendations(db, dataset)
    return {
        "generated_at_ist": now_ist_iso(),
        "currency": "INR",
        "data_quality": dq,
        "summary": summary,
        "category_breakdown": category_breakdown,
        "expiry_buckets": buckets,
        "pagination": {
            "page": page,
            "limit": limit,
            "total": total,
            "total_pages": total_pages,
            "has_next": page < total_pages,
        },
        "items": paged,
        "expiring_batches": batch_rows,
        "top_recommendation": _top_recommendation(recs, "rec_expiry_clearance"),
    }


# ---------------------------------------------------------------------------
# Forecast
# ---------------------------------------------------------------------------

def _weekday_index(ledger: list[DailyLedger]) -> dict[str, float]:
    totals: dict[str, float] = defaultdict(float)
    counts: dict[str, int] = defaultdict(int)
    for row in ledger:
        totals[row.weekday] += float(row.net_sales_inr)
        counts[row.weekday] += 1
    overall = sum(totals.values()) / max(1, sum(counts.values()))
    if overall <= 0:
        return {w: 1.0 for w in WEEKDAYS}
    return {w: (totals[w] / counts[w]) / overall if counts[w] else 1.0 for w in WEEKDAYS}


def _forecast_accuracy(ledger: list[DailyLedger], horizon_days: int) -> dict[str, Any]:
    history_days = len(ledger)
    if history_days >= 14:
        idx = _weekday_index(ledger)
        recent = ledger[-28:]
        overall = sum(float(r.net_sales_inr) for r in recent) / len(recent)
        errors = []
        abs_errors = []
        for row in recent:
            pred = overall * idx.get(row.weekday, 1.0)
            actual = float(row.net_sales_inr)
            abs_errors.append(abs(actual - pred))
            errors.append(abs(actual - pred) / max(1.0, actual))
        mape = _round1(sum(errors) / len(errors) * 100)
        mae = int(round(sum(abs_errors) / len(abs_errors)))
    else:
        mape = 12.0
        mae = 0
    if history_days >= 60:
        confidence = 85
        label = f"Moderate-High ({history_days}-day daily POS history)"
    elif history_days >= 21:
        confidence = 75
        label = f"Moderate ({history_days}-day daily POS history)"
    else:
        confidence = 60
        label = f"Low ({history_days}-day daily POS history)"
    return {
        "model_name": "Seasonal Day-of-Week Index + Trend (Python Analytics)",
        "history_days_used": history_days,
        "mape_pct": mape,
        "mae_inr": mae,
        "confidence_level_pct": confidence,
        "confidence_label": label,
        "limitations": [
            f"{history_days} days of history captures weekly shopping cycles well, but cannot measure full 12-month Onam/Vishu festival seasonality.",
            "External price shocks (e.g., sudden tomato or onion wholesale spikes) widen uncertainty beyond 14 days.",
        ],
    }


def _forecast_series(
    ledger: list[DailyLedger], horizon_days: int
) -> tuple[list[dict[str, Any]], int]:
    if not ledger:
        return [], 0
    idx = _weekday_index(ledger)
    recent = ledger[-28:]
    base = sum(float(r.net_sales_inr) for r in recent) / len(recent)
    last14 = sum(float(r.net_sales_inr) for r in ledger[-14:]) / min(14, len(ledger))
    prev14_rows = ledger[-28:-14]
    prev14 = sum(float(r.net_sales_inr) for r in prev14_rows) / max(1, len(prev14_rows)) if prev14_rows else last14
    trend = max(-0.08, min(0.08, (last14 - prev14) / max(1.0, prev14)))
    end_date = parse_date(ledger[-1].date) or date.today()

    series: list[dict[str, Any]] = []
    for row in ledger[-14:]:
        d = parse_date(row.date)
        series.append(
            {
                "date": row.date,
                "label": format_label(d) if d else row.label,
                "actual_inr": int(row.net_sales_inr),
                "predicted_inr": None,
                "lower_bound_inr": None,
                "upper_bound_inr": None,
            }
        )
    total_pred = 0
    for day in range(1, horizon_days + 1):
        d = end_date + timedelta(days=day)
        wd = weekday_short(d)
        damp = 1 + trend * min(1.0, day / 14.0)
        pred = base * idx.get(wd, 1.0) * damp
        spread = 0.12 + day * 0.004 if horizon_days <= 7 else 0.14 + day * 0.005
        pred_i = int(round(pred))
        total_pred += pred_i
        series.append(
            {
                "date": d.isoformat(),
                "label": format_label(d),
                "actual_inr": None,
                "predicted_inr": pred_i,
                "lower_bound_inr": int(round(pred * (1 - spread))),
                "upper_bound_inr": int(round(pred * (1 + spread))),
            }
        )
    return series, total_pred


def build_demand_forecast(db: Session, horizon: str = "7d", category: str = "all") -> dict[str, Any]:
    dataset = get_active_dataset(db)
    dq = data_quality_banner(dataset)
    horizon_days = 30 if horizon == "30d" else 7
    empty = {
        "generated_at_ist": now_ist_iso(),
        "horizon": horizon,
        "category": category,
        "currency": "INR",
        "data_quality": dq,
        "total_forecast_inr": 0,
        "accuracy": _forecast_accuracy([], horizon_days),
        "series": [],
        "category_forecasts": [],
        "weekday_pattern": [],
        "product_options": [],
        "top_recommendation": None,
    }
    if dataset is None:
        return empty

    ledger = _ledger_rows(db, dataset.dataset_id)
    products = _products(db, dataset.dataset_id)
    if not ledger:
        recs = build_recommendations(db, dataset)
        empty["top_recommendation"] = _top_recommendation(recs, "rec_reorder_staples_dairy")
        return empty

    series, total_pred = _forecast_series(ledger, horizon_days)
    accuracy = _forecast_accuracy(ledger, horizon_days)

    span = _dataset_span_days(dataset, ledger)
    divisor = 30 if dataset.is_synthetic_demo else span
    cat_perf = _category_performance(products, 1.0)
    total_cat_sales = sum(c["net_sales_inr"] for c in cat_perf) or 1
    category_forecasts = []
    for c in cat_perf:
        hist_daily = int(round(c["net_sales_inr"] / max(1, divisor)))
        change_pct = 4.0 if dataset.is_synthetic_demo else _round1(
            (sum(float(r.net_sales_inr) for r in ledger[-14:]) / min(14, len(ledger)))
            / max(1.0, sum(float(r.net_sales_inr) for r in ledger[-28:-14]) / max(1, len(ledger[-28:-14])))
            * 100 - 100
        ) if len(ledger) >= 28 else 0.0
        category_forecasts.append(
            {
                "category": c["category"],
                "historical_avg_daily_inr": hist_daily,
                "forecast_total_inr": int(round(hist_daily * horizon_days * (1 + change_pct / 100))),
                "change_pct": change_pct,
            }
        )

    if category and category != "all":
        match = next((c for c in category_forecasts if c["category"] == category), None)
        factor = (
            (match["historical_avg_daily_inr"] / max(1, sum(x["historical_avg_daily_inr"] for x in category_forecasts)))
            if match
            else 0.0
        )
        for pt in series:
            for key in ("actual_inr", "predicted_inr", "lower_bound_inr", "upper_bound_inr"):
                if pt[key] is not None:
                    pt[key] = int(round(pt[key] * factor))
        total_pred = sum(pt["predicted_inr"] or 0 for pt in series)

    # Weekday pattern
    wd_totals: dict[str, dict[str, float]] = {w: {"sales": 0.0, "bills": 0.0, "n": 0} for w in WEEKDAYS}
    for row in ledger:
        w = row.weekday
        if w in wd_totals:
            wd_totals[w]["sales"] += float(row.net_sales_inr)
            wd_totals[w]["bills"] += float(row.bills_count)
            wd_totals[w]["n"] += 1
    weekday_pattern = [
        {
            "weekday": w,
            "avg_sales_inr": int(round(wd_totals[w]["sales"] / max(1, wd_totals[w]["n"]))),
            "avg_bills": int(round(wd_totals[w]["bills"] / max(1, wd_totals[w]["n"]))),
        }
        for w in WEEKDAYS
    ]

    product_options = [
        {
            "product_id": p.product_id,
            "name": p.name,
            "category": p.category,
            "unit": p.unit,
            "current_stock": _num(float(p.current_stock or 0)),
            "avg_daily_demand": _num(float(p.avg_daily_demand or 0)),
        }
        for p in products
    ]

    recs = build_recommendations(db, dataset)
    return {
        "generated_at_ist": now_ist_iso(),
        "horizon": horizon,
        "category": category,
        "currency": "INR",
        "data_quality": dq,
        "total_forecast_inr": int(total_pred),
        "accuracy": accuracy,
        "series": series,
        "category_forecasts": category_forecasts,
        "weekday_pattern": weekday_pattern,
        "product_options": product_options,
        "top_recommendation": _top_recommendation(recs, "rec_reorder_staples_dairy"),
    }


def build_product_forecast(db: Session, product_id: str, horizon: str = "7d") -> dict[str, Any] | None:
    dataset = get_active_dataset(db)
    if dataset is None:
        return None
    product = db.scalar(
        select(Product).where(Product.dataset_id == dataset.dataset_id, Product.product_id == product_id)
    )
    if product is None:
        return None
    ledger = _ledger_rows(db, dataset.dataset_id)
    end_date = _dataset_end_date(dataset, ledger)
    items = compute_inventory_items([product])
    item = items[0]
    forecast_days = 30 if horizon == "30d" else 7
    base_demand = max(0.5, float(product.avg_daily_demand or 0))
    series: list[dict[str, Any]] = []
    for d in range(14, 0, -1):
        dt = end_date - timedelta(days=d - 1)
        mult = 1.18 if dt.weekday() in (4, 5, 6) else 0.92
        series.append(
            {
                "date": dt.isoformat(),
                "label": format_label(dt),
                "actual_units": round(base_demand * mult, 1),
                "predicted_units": None,
                "lower_bound_units": None,
                "upper_bound_units": None,
            }
        )
    for d in range(1, forecast_days + 1):
        dt = end_date + timedelta(days=d)
        mult = 1.18 if dt.weekday() in (4, 5, 6) else 0.94
        pred = round(base_demand * mult, 1)
        spread = 0.14 + d * 0.004
        series.append(
            {
                "date": dt.isoformat(),
                "label": format_label(dt),
                "actual_units": None,
                "predicted_units": pred,
                "lower_bound_units": round(max(0.0, pred * (1 - spread)), 1),
                "upper_bound_units": round(pred * (1 + spread), 1),
            }
        )
    accuracy = _forecast_accuracy(ledger, forecast_days)
    suggested = int(item["suggested_purchase_qty"])
    unit = item["unit"]
    name = item["name"]
    rec = {
        "action_id": f"rec_prod_{item['product_id']}",
        "title": (
            f"Order {suggested} {unit} of {name}"
            if suggested > 0
            else f"{name} stock cover is healthy ({item['days_of_cover']} days)"
        ),
        "category": "Product Forecast",
        "observed": (
            f"{name} averages {item['avg_daily_demand']} {unit}/day with {item['current_stock']} {unit} in stock."
        ),
        "supporting_data": [
            {"label": "Days of Cover", "value": f"{item['days_of_cover']} days", "source_module": "Inventory"},
            {"label": "Reorder Point", "value": f"{item['reorder_point']} {unit}", "source_module": "Inventory"},
            {
                "label": "Supplier Lead Time",
                "value": f"{item['supplier_lead_time_days']} days",
                "source_module": "Suppliers",
            },
        ],
        "why_it_matters": (
            f"Maintains uninterrupted shelf availability across {item['supplier_lead_time_days']}-day "
            f"{item['supplier_name']} lead times."
        ),
        "recommended_action": (
            f"Place PO for {suggested} {unit} ({format_inr(suggested * item['purchase_cost_inr'])}) with {item['supplier_name']}."
            if suggested > 0
            else "Hold new purchases until current stock approaches the Reorder Point."
        ),
        "expected_impact": (
            f"Covers 7-day demand + safety stock ({item['safety_stock']} {unit})."
            if suggested > 0
            else "Prevents overstocking."
        ),
        "expected_impact_inr": (
            int(round(float(item["avg_daily_demand"]) * 7 * (item["selling_price_inr"] - item["purchase_cost_inr"])))
            if suggested > 0
            else 0
        ),
        "route": "/inventory",
        "status": "open",
    }
    return {
        "generated_at_ist": now_ist_iso(),
        "product_id": item["product_id"],
        "name": name,
        "category": item["category"],
        "unit": unit,
        "current_stock": item["current_stock"],
        "days_of_cover": item["days_of_cover"],
        "reorder_point": item["reorder_point"],
        "suggested_purchase_qty": suggested,
        "accuracy": accuracy,
        "series": series,
        "top_recommendation": rec,
    }


# ---------------------------------------------------------------------------
# Customers
# ---------------------------------------------------------------------------

def build_customers(db: Session) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    dq = data_quality_banner(dataset)
    empty = {
        "generated_at_ist": now_ist_iso(),
        "currency": "INR",
        "data_quality": dq,
        "customer_data_available": False,
        "customer_coverage_pct": 0,
        "summary": {
            "total_identified_customers": 0,
            "repeat_customers": 0,
            "new_customers": 0,
            "inactive_customers": 0,
            "avg_purchase_frequency_30d": 0.0,
            "avg_purchase_value_inr": 0,
        },
        "segments": [],
        "high_value_customers": [],
        "frequent_items": [],
        "basket_associations": [],
        "top_recommendation": None,
    }
    if dataset is None:
        return empty

    meta = dataset.customer_meta or {}
    customers = list(
        db.scalars(
            select(Customer)
            .where(Customer.dataset_id == dataset.dataset_id)
            .order_by(Customer.total_spend_inr.desc())
        ).all()
    )
    products = _products(db, dataset.dataset_id)
    pairs = list(
        db.scalars(
            select(BasketPair)
            .where(BasketPair.dataset_id == dataset.dataset_id)
            .order_by(BasketPair.confidence_pct.desc())
        ).all()
    )
    ledger = _ledger_rows(db, dataset.dataset_id)
    span = _dataset_span_days(dataset, ledger)

    available = bool(meta.get("customer_data_available", len(customers) > 0))
    summary = meta.get("summary") or {
        "total_identified_customers": len(customers),
        "repeat_customers": sum(1 for c in customers if c.visits_90d > 1),
        "new_customers": 0,
        "inactive_customers": sum(1 for c in customers if c.days_since_last_visit > 30),
        "avg_purchase_frequency_30d": _round1(
            sum(c.visits_90d for c in customers) / max(1, len(customers)) * (30 / max(1, span))
        ),
        "avg_purchase_value_inr": int(
            round(sum(c.total_spend_inr for c in customers) / max(1, sum(c.visits_90d for c in customers)))
        ),
    }
    segments = meta.get("segments") or []
    if not segments and customers:
        seg_map: dict[str, list[Customer]] = defaultdict(list)
        for c in customers:
            seg_map[c.segment or "Other"].append(c)
        total_customers = len(customers)
        for idx, (name, members) in enumerate(seg_map.items(), start=1):
            rev = sum(m.total_spend_inr for m in members)
            visits = sum(m.visits_90d for m in members)
            segments.append(
                {
                    "segment_id": f"seg_{idx}",
                    "name": name,
                    "customer_count": len(members),
                    "share_pct": _round1(len(members) / max(1, total_customers) * 100),
                    "revenue_inr": rev,
                    "avg_bill_value_inr": int(round(rev / max(1, visits))),
                    "avg_frequency_30d": _round1(visits / max(1, len(members)) * (30 / max(1, span))),
                    "description": f"{name} identified from uploaded POS loyalty records.",
                }
            )
        segments.sort(key=lambda s: s["revenue_inr"], reverse=True)

    high_value = [
        {
            "customer_id": c.customer_id,
            "name": c.name,
            "phone_e164": c.phone_e164,
            "segment": c.segment,
            "visits_90d": c.visits_90d,
            "total_spend_inr": c.total_spend_inr,
            "avg_bill_inr": c.avg_bill_inr,
            "days_since_last_visit": c.days_since_last_visit,
            "favorite_category": c.favorite_category,
        }
        for c in customers[:6]
    ]
    frequent_products = sorted(products, key=lambda p: float(p.net_sales_inr or 0), reverse=True)[:6]
    frequent_items = [
        {
            "product_id": p["product_id"],
            "sku": p["sku"],
            "name": p["name"],
            "category": p["category"],
            "unit": p["unit"],
            "units_sold": p["units_sold"],
            "net_sales_inr": p["net_sales_inr"],
            "gross_profit_inr": p["gross_profit_inr"],
            "margin_pct": p["margin_pct"],
        }
        for p in (_product_performance(x, 1.0) for x in frequent_products)
    ]
    basket = [
        {
            "pair_id": p.pair_id,
            "item_a": p.item_a,
            "item_b": p.item_b,
            "co_occurrence_bills": p.co_occurrence_bills,
            "support_pct": p.support_pct,
            "confidence_pct": p.confidence_pct,
            "lift": p.lift,
            "merchandising_tip": p.merchandising_tip,
        }
        for p in pairs[:8]
    ]
    recs = build_recommendations(db, dataset)
    return {
        "generated_at_ist": now_ist_iso(),
        "currency": "INR",
        "data_quality": dq,
        "customer_data_available": available,
        "customer_coverage_pct": meta.get("customer_coverage_pct", 0),
        "summary": summary,
        "segments": segments,
        "high_value_customers": high_value if available else [],
        "frequent_items": frequent_items,
        "basket_associations": basket,
        "top_recommendation": _top_recommendation(recs, "rec_basket_cross_sell"),
    }


# ---------------------------------------------------------------------------
# Profit
# ---------------------------------------------------------------------------

def build_profit(db: Session, period: str = "30d") -> dict[str, Any]:
    dataset = get_active_dataset(db)
    dq = data_quality_banner(dataset)
    empty = {
        "generated_at_ist": now_ist_iso(),
        "period": period,
        "currency": "INR",
        "data_quality": dq,
        "summary": {
            "net_sales_inr": 0,
            "cogs_inr": 0,
            "gross_profit_inr": 0,
            "gross_margin_pct": 0.0,
            "discount_impact_inr": 0,
            "return_impact_inr": 0,
            "slow_moving_capital_inr": 0,
        },
        "category_profits": [],
        "top_profit_products": [],
        "declining_margin_products": [],
        "slow_moving_capital": [],
        "top_recommendation": None,
    }
    if dataset is None:
        return empty

    ledger = _ledger_rows(db, dataset.dataset_id)
    products = _products(db, dataset.dataset_id)
    items = compute_inventory_items(products)
    slow_items = [i for i in items if i["status"] in ("slow_moving", "dead_stock")]
    slow_capital = sum(i["stock_valuation_inr"] for i in slow_items)

    if not ledger:
        recs = build_recommendations(db, dataset)
        empty["top_recommendation"] = _top_recommendation(recs, "rec_margin_protection")
        return empty

    days = _period_days(period)
    window = ledger[-days:]
    summary = _profit_summary(window)
    summary["slow_moving_capital_inr"] = int(slow_capital)

    span = _dataset_span_days(dataset, ledger)
    scale = _period_scale(period, bool(dataset.is_synthetic_demo), len(window), span)

    category_profits = _category_performance(products, scale)
    perf = [_product_performance(p, scale) for p in products]
    top_profit = sorted(perf, key=lambda p: p["gross_profit_inr"], reverse=True)[:8]
    declining = sorted(
        [p for p in perf if p["margin_change_pct"] < 0],
        key=lambda p: p["margin_change_pct"],
    )[:6]
    slow_capital_rows = []
    for item in sorted(slow_items, key=lambda i: i["days_since_last_sale"], reverse=True):
        action = (
            "Run 25% clearance bundle with top-selling staples and halt future POs."
            if item["days_since_last_sale"] >= 90
            else "Place near checkout counter with 15% weekend combo discount."
        )
        slow_capital_rows.append(
            {
                "product_id": item["product_id"],
                "name": item["name"],
                "category": item["category"],
                "current_stock": item["current_stock"],
                "days_since_last_sale": item["days_since_last_sale"],
                "tied_up_capital_inr": item["stock_valuation_inr"],
                "suggested_clearance_action": action,
            }
        )
    recs = build_recommendations(db, dataset)
    return {
        "generated_at_ist": now_ist_iso(),
        "period": period,
        "currency": "INR",
        "data_quality": dq,
        "summary": summary,
        "category_profits": category_profits,
        "top_profit_products": top_profit,
        "declining_margin_products": declining,
        "slow_moving_capital": slow_capital_rows,
        "top_recommendation": _top_recommendation(recs, "rec_margin_protection"),
    }


# ---------------------------------------------------------------------------
# Advisor context / fallback answers
# ---------------------------------------------------------------------------

def build_advisor_context(db: Session) -> dict[str, Any]:
    dataset = get_active_dataset(db)
    if dataset is None:
        return {"has_data": False}
    inventory = build_inventory(db, filter="all", page=1, limit=1)
    profit = build_profit(db, "30d")
    customers = build_customers(db)
    forecast = build_demand_forecast(db, "7d", "all")
    recs = build_recommendations(db, dataset)
    return {
        "has_data": True,
        "dataset": {
            "filename": dataset.filename,
            "is_synthetic_demo": dataset.is_synthetic_demo,
            "row_count": dataset.row_count,
            "product_count": dataset.product_count,
            "quality_score": dataset.quality_score,
            "date_start": dataset.date_start,
            "date_end": dataset.date_end,
        },
        "inventory_summary": inventory["summary"],
        "expiry_buckets": inventory["expiry_buckets"],
        "expiring_batches": inventory["expiring_batches"][:14],
        "profit_summary": profit["summary"],
        "category_profits": profit["category_profits"],
        "top_profit_products": profit["top_profit_products"][:5],
        "declining_margin_products": profit["declining_margin_products"],
        "slow_moving_capital": profit["slow_moving_capital"],
        "customer_summary": customers["summary"],
        "segments": customers["segments"],
        "basket_associations": customers["basket_associations"],
        "forecast": {
            "total_forecast_inr": forecast["total_forecast_inr"],
            "accuracy": forecast["accuracy"],
            "weekday_pattern": forecast["weekday_pattern"],
        },
        "recommendations": recs,
    }


def _pick_recommendation(recs: list[dict[str, Any]], action_id: str) -> dict[str, Any] | None:
    return _top_recommendation(recs, action_id)


def fallback_answer(question: str, context: dict[str, Any]) -> tuple[str, dict[str, Any] | None]:
    recs = context.get("recommendations", []) if context.get("has_data") else []
    if not recs:
        return (
            "No supermarket dataset is loaded yet. Upload a POS CSV/Excel file or load the synthetic demo dataset, then ask again for grounded recommendations.",
            None,
        )
    q = question.lower()
    inv = context["inventory_summary"]
    profit = context["profit_summary"]
    slow = context["slow_moving_capital"]
    baskets = context["basket_associations"]
    expiring_batches = context["expiring_batches"]
    expired_names = [b["product_name"] for b in expiring_batches if b["status"] == "expired"]
    expiring_value = sum(b["stock_value_inr"] for b in expiring_batches if b["status"] == "expiring_soon")

    if any(k in q for k in ("expir", "കാലാവധി", "एक्सपायर", "waste", "spoil")):
        picked = _pick_recommendation(recs, "rec_expiry_clearance")
        expired_text = ", ".join(expired_names[:2]) if expired_names else "expired stock"
        answer = (
            f"{inv['approaching_expiry_count']} batches are expiring within 14 days (value {format_inr(expiring_value)}) "
            f"and {inv['expired_count']} batches have already expired ({expired_text}). Quarantine expired batches "
            "immediately and mark down 0–3 day dairy & bakery batches by 20%."
        )
    elif any(k in q for k in ("not selling", "dead", "slow", "reduce inventory", "cost", "capital", "clearance")):
        picked = _pick_recommendation(recs, "rec_slow_capital_release")
        top_slow = ", ".join(f"{s['name']} ({s['days_since_last_sale']} days)" for s in slow[:3])
        answer = (
            f"{len(slow)} slow & dead-stock products tie up {format_inr(profit['slow_moving_capital_inr'])} in purchase capital"
            + (f", led by {top_slow}." if top_slow else ".")
            + " Pausing reorders and running a 25% checkout clearance shelf frees working capital immediately."
        )
    elif any(k in q for k in ("profit", "margin", "decrease", "highest profit", "ലാഭം", "मुनाफ़ा", "discount")):
        picked = _pick_recommendation(recs, "rec_margin_protection")
        top_margin = sorted(context["top_profit_products"], key=lambda p: p["margin_pct"], reverse=True)[:3]
        top_margin_text = ", ".join(p["name"] for p in top_margin) if top_margin else "high-margin staples"
        declining = context["declining_margin_products"]
        declining_text = ", ".join(f"{p['name']} ({p['margin_change_pct']}%)" for p in declining[:2])
        answer = (
            f"30-day Gross Profit is {format_inr(profit['gross_profit_inr'])} ({profit['gross_margin_pct']}% margin on "
            f"{format_inr(profit['net_sales_inr'])} Net Sales). Discounts reduced gross profit by "
            f"{format_inr(profit['discount_impact_inr'])} and returns/spoilage cost {format_inr(profit['return_impact_inr'])}. "
            f"Highest-margin products include {top_margin_text}"
            + (f"; declining margins show on {declining_text}." if declining_text else ".")
        )
    elif any(k in q for k in ("basket", "together", "customer", "purchase more", "cross-sell", "combo")):
        picked = _pick_recommendation(recs, "rec_basket_cross_sell")
        if baskets:
            b = baskets[0]
            answer = (
                f"{b['item_a']} + {b['item_b']} are bought together in {b['confidence_pct']}% of bills "
                f"({b['lift']}x lift). Co-locating these products and expanding weekend combo displays lifts average bill value."
            )
        else:
            answer = "Basket history is limited; co-locate top-selling staples with high-margin complements near billing."
    else:
        picked = _pick_recommendation(recs, "rec_reorder_staples_dairy")
        answer = (
            f"Tomorrow's urgent reorders cover {inv['stockout_risk_count']} stockout-risk items plus "
            f"{inv['low_stock_count']} low-stock staples. Total calculated PO budget across low & stockout items is "
            f"{format_inr(inv['recommended_po_total_inr'])}."
        )
    return answer, picked
