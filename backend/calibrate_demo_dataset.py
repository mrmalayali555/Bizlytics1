"""Generates an internally coherent 1,095-day (3-Year: 2024–2026) Kerala supermarket dataset (Malabar Fresh Mart).

Reconciles `inventory-overview.json`, `daily-ledger-90d.json`, `annual-analytics-365d.json`,
`overview-summary.json`, `profit-intelligence.json`, `forecast-demand.json`, and
`advisor-recommendations.json` from a single deterministic 2024–2026 model with organic
Onam/Diwali/Vishu/Eid/Christmas surges, monsoon shifts, payday cycles, and AR(1) variance.
"""

from __future__ import annotations

import json
import math
import random
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOCK_DIR = ROOT / "mock-data"
GENERATED_AT = "2026-12-29T14:15:00+05:30"
DATA_QUALITY = {
    "score": 92,
    "status": "good",
    "warning_message": None,
    "is_synthetic_demo": True,
    "data_source_label": "Synthetic Demonstration Dataset — Malabar Fresh Mart (Kochi, Kerala)",
}

rng = random.Random(20261229)

MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

FESTIVAL_BY_DATE: dict[str, tuple[str, float]] = {
    # Year 1 (2024 Kerala & Indian festival calendar — authentic lunar/solar dates)
    "2024-01-01": ("New Year Day", 1.15),
    "2024-01-13": ("Pongal / Makara Vilakku Eve", 1.16),
    "2024-01-14": ("Makara Vilakku", 1.25),
    "2024-01-15": ("Pongal", 1.19),
    "2024-03-08": ("Maha Shivaratri", 1.14),
    "2024-03-31": ("Easter Sunday", 1.22),
    "2024-04-09": ("Eid al-Fitr Eve", 1.20),
    "2024-04-10": ("Eid al-Fitr", 1.28),
    "2024-04-12": ("Vishu Prep", 1.21),
    "2024-04-13": ("Vishu Eve", 1.34),
    "2024-04-14": ("Vishu Festival", 1.44),
    "2024-04-15": ("Vishu", 1.28),
    "2024-04-19": ("Thrissur Pooram Rush", 1.18),
    "2024-06-16": ("Eid al-Adha Eve", 1.20),
    "2024-06-17": ("Eid al-Adha", 1.26),
    "2024-09-06": ("Atham (Onam Start)", 1.14),
    "2024-09-09": ("Chothi (Onam Week)", 1.19),
    "2024-09-11": ("Anizham (Onam Ramp)", 1.28),
    "2024-09-12": ("Thriketta (Onam Rush)", 1.36),
    "2024-09-13": ("Moolam (Onam Shopping)", 1.48),
    "2024-09-14": ("Uthradam (Onam Peak Rush)", 1.72),
    "2024-09-15": ("Thiruvonam (Onam Sadhya)", 1.64),
    "2024-09-16": ("Avittom (Onam Post)", 1.28),
    "2024-09-17": ("Chathayam", 1.15),
    "2024-10-11": ("Mahanavami", 1.20),
    "2024-10-12": ("Vijayadashami", 1.25),
    "2024-10-29": ("Diwali Dhanteras", 1.21),
    "2024-10-30": ("Diwali Choti", 1.32),
    "2024-10-31": ("Diwali Festival", 1.43),
    "2024-11-01": ("Diwali Post-Holiday", 1.22),
    "2024-12-22": ("Pre-Christmas Sunday", 1.26),
    "2024-12-23": ("Christmas Shopping", 1.27),
    "2024-12-24": ("Christmas Eve", 1.41),
    "2024-12-25": ("Christmas Day", 1.33),
    "2024-12-31": ("New Year Eve", 1.24),
    # Year 2 (2025 Kerala & Indian festival calendar)
    "2025-01-01": ("New Year Day", 1.15),
    "2025-01-13": ("Makara Vilakku / Pongal", 1.17),
    "2025-01-14": ("Makara Vilakku / Pongal", 1.26),
    "2025-01-15": ("Makara Vilakku / Pongal", 1.20),
    "2025-02-26": ("Maha Shivaratri", 1.14),
    "2025-03-30": ("Eid al-Fitr Eve", 1.21),
    "2025-03-31": ("Eid al-Fitr", 1.30),
    "2025-04-12": ("Vishu Prep", 1.22),
    "2025-04-13": ("Vishu Eve", 1.35),
    "2025-04-14": ("Vishu Festival", 1.46),
    "2025-04-15": ("Vishu", 1.31),
    "2025-04-20": ("Easter Sunday", 1.20),
    "2025-06-06": ("Eid al-Adha", 1.22),
    "2025-06-07": ("Eid al-Adha Weekend", 1.26),
    "2025-08-27": ("Atham (Onam Start)", 1.14),
    "2025-08-30": ("Swathi (Onam Ramp)", 1.21),
    "2025-09-01": ("Anizham (Onam Rush)", 1.29),
    "2025-09-02": ("Moolam (Onam Shopping)", 1.38),
    "2025-09-03": ("Pooradam (Onam Rush)", 1.50),
    "2025-09-04": ("Uthradam (Onam Peak Rush)", 1.74),
    "2025-09-05": ("Thiruvonam (Onam Sadhya)", 1.65),
    "2025-09-06": ("Avittom", 1.30),
    "2025-09-07": ("Chathayam", 1.16),
    "2025-10-01": ("Mahanavami", 1.20),
    "2025-10-02": ("Vijayadashami", 1.26),
    "2025-10-19": ("Diwali Dhanteras", 1.22),
    "2025-10-20": ("Diwali Choti", 1.34),
    "2025-10-21": ("Diwali Festival", 1.45),
    "2025-10-22": ("Diwali Post-Holiday", 1.20),
    "2025-12-22": ("Pre-Christmas Rush", 1.22),
    "2025-12-23": ("Christmas Shopping", 1.27),
    "2025-12-24": ("Christmas Eve", 1.42),
    "2025-12-25": ("Christmas Day", 1.35),
    "2025-12-31": ("New Year Eve", 1.25),
    # Year 3 (2026 Kerala & Indian festival calendar)
    "2026-01-01": ("New Year Day", 1.16),
    "2026-01-13": ("Makara Vilakku / Pongal", 1.18),
    "2026-01-14": ("Makara Vilakku / Pongal", 1.28),
    "2026-01-15": ("Makara Vilakku / Pongal", 1.22),
    "2026-02-14": ("Maha Shivaratri", 1.12),
    "2026-02-15": ("Maha Shivaratri", 1.16),
    "2026-03-19": ("Eid al-Fitr Eve", 1.22),
    "2026-03-20": ("Eid al-Fitr", 1.32),
    "2026-03-21": ("Eid al-Fitr Weekend", 1.20),
    "2026-04-05": ("Easter Sunday", 1.18),
    "2026-04-12": ("Vishu Prep", 1.24),
    "2026-04-13": ("Vishu Eve", 1.38),
    "2026-04-14": ("Vishu Festival", 1.48),
    "2026-04-15": ("Vishu", 1.34),
    "2026-05-27": ("Eid al-Adha", 1.25),
    "2026-08-17": ("Atham (Onam Start)", 1.14),
    "2026-08-20": ("Swathi (Onam Ramp)", 1.20),
    "2026-08-22": ("Anizham (Onam Rush)", 1.30),
    "2026-08-23": ("Onam Weekend", 1.42),
    "2026-08-24": ("Pooradam / Uthradam Eve", 1.56),
    "2026-08-25": ("Uthradam (Onam Peak Rush)", 1.76),
    "2026-08-26": ("Thiruvonam (Onam Sadhya)", 1.68),
    "2026-08-27": ("Avittom", 1.32),
    "2026-08-28": ("Chathayam", 1.16),
    "2026-10-18": ("Mahanavami", 1.22),
    "2026-10-19": ("Vijayadashami", 1.28),
    "2026-11-06": ("Diwali Dhanteras", 1.24),
    "2026-11-07": ("Diwali Choti", 1.36),
    "2026-11-08": ("Diwali Festival", 1.46),
    "2026-11-09": ("Diwali Post-Holiday", 1.22),
    "2026-12-22": ("Pre-Christmas Rush", 1.23),
    "2026-12-23": ("Christmas Shopping", 1.28),
    "2026-12-24": ("Christmas Eve", 1.45),
    "2026-12-25": ("Christmas Day", 1.38),
}


def fmt_inr(n: int) -> str:
    s = str(abs(int(round(n))))
    if len(s) <= 3:
        res = s
    else:
        last3 = s[-3:]
        rest = s[:-3]
        parts = []
        while len(rest) > 2:
            parts.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            parts.insert(0, rest)
        res = ",".join(parts) + "," + last3
    return f"{'-' if n < 0 else ''}₹{res}"


def main() -> None:
    existing_inv = json.loads((MOCK_DIR / "inventory-overview.json").read_text(encoding="utf-8"))
    raw_items = existing_inv["items"]

    # Assign a realistic retail mix across the 90 Kerala SKUs:
    # ~11 stockout_risk, ~14 low_stock, ~12 overstocked (healthy velocity but excess shelf stock),
    # ~43 healthy well-balanced SKUs, 5 slow_moving, 5 dead_stock
    dead_ids = {i["product_id"] for i in raw_items if i["status"] == "dead_stock"}
    slow_ids = {i["product_id"] for i in raw_items if i["status"] == "slow_moving"}
    stockout_target_ids = {
        "PRD-001", "PRD-004", "PRD-027", "PRD-029", "PRD-030", "PRD-031",
        "PRD-017", "PRD-019", "PRD-043", "PRD-054", "PRD-065",
    }
    overstocked_target_ids = {
        "PRD-006", "PRD-009", "PRD-011", "PRD-037", "PRD-041", "PRD-049",
        "PRD-056", "PRD-060", "PRD-069", "PRD-074", "PRD-081", "PRD-086",
    }
    low_target_ids = {
        "PRD-002", "PRD-003", "PRD-007", "PRD-014", "PRD-015", "PRD-018",
        "PRD-021", "PRD-028", "PRD-033", "PRD-035", "PRD-044", "PRD-053",
        "PRD-059", "PRD-070",
    }

    items = []
    for item in raw_items:
        p = dict(item)
        pid = p["product_id"]
        demand = max(0.2, float(p["avg_daily_demand"]))
        lead = max(1, int(p["supplier_lead_time_days"]))
        safety = max(2, int(p["safety_stock"]))
        rop = int(round(demand * lead + safety))
        cost = int(p["purchase_cost_inr"])

        if pid in dead_ids or p["status"] == "dead_stock":
            days_idle = int(p.get("days_since_last_sale") or 98)
            if days_idle < 90:
                days_idle = 96
            demand = 0.2
            stock = max(8, int(p["current_stock"]))
            transit = 0
            status = "dead_stock"
            suggested = 0
            days_cover = round(stock / 0.2, 1)
        elif pid in slow_ids or p["status"] == "slow_moving":
            days_idle = max(48, min(85, int(p.get("days_since_last_sale") or 58)))
            demand = round(min(0.6, float(demand)), 1)
            stock = max(18, int(p["current_stock"]))
            transit = 0
            status = "slow_moving"
            suggested = 0
            days_cover = round(stock / max(0.2, demand), 1)
        elif pid in stockout_target_ids:
            days_idle = 0
            # Below supplier lead time -> urgent risk
            stock = max(4, int(round(demand * max(0.45, lead * 0.55))))
            transit = 0
            status = "stockout_risk"
            target_cover = lead + 7
            suggested = max(0, int(round(demand * target_cover + safety - stock - transit)))
            days_cover = round(stock / demand, 1)
        elif pid in low_target_ids:
            days_idle = 0
            # Above lead time, but below reorder point
            stock = max(10, min(rop - 2, int(round(rop * 0.78))))
            transit = int(round(demand * 2)) if rng.random() < 0.35 else 0
            status = "low_stock"
            target_cover = lead + 7
            suggested = max(0, int(round(demand * target_cover + safety - stock - transit)))
            days_cover = round(stock / demand, 1)
        elif pid in overstocked_target_ids:
            days_idle = int(rng.choice([1, 2, 3]))
            cover_target = rng.randint(40, 58)
            stock = max(int(round(demand * cover_target)), rop + 20)
            transit = 0
            status = "healthy"  # Overstocked slow-velocity/excess active item (days_of_cover >= 35d)
            suggested = 0
            days_cover = round(stock / demand, 1)
        else:
            days_idle = 0
            cover_target = rng.randint(10, 21)
            stock = max(rop + 4, int(round(demand * cover_target)))
            transit = 0
            status = "healthy"
            suggested = 0
            days_cover = round(stock / demand, 1)

        p["avg_daily_demand"] = round(demand, 1) if demand < 1 else int(round(demand))
        p["current_stock"] = int(stock)
        p["stock_in_transit"] = int(transit)
        p["safety_stock"] = int(safety)
        p["reorder_point"] = int(rop)
        p["days_of_cover"] = float(days_cover)
        p["suggested_purchase_qty"] = int(suggested)
        p["stock_valuation_inr"] = int(stock * cost)
        p["days_since_last_sale"] = int(days_idle)
        p["status"] = status
        items.append(p)

    # Reconcile 30-day SKU-level sales, COGS, profit, discounts, returns
    sku_perf = []
    for p in items:
        demand = float(p["avg_daily_demand"])
        if p["status"] in ("dead_stock", "slow_moving"):
            units_30 = 2 if p["status"] == "slow_moving" else 0
        else:
            mult = rng.uniform(0.92, 1.09)
            units_30 = max(1, int(round(demand * 30 * mult)))

        price = int(p["selling_price_inr"])
        cost = int(p["purchase_cost_inr"])
        gross_rev = units_30 * price
        disc_rate = 0.032 if p["category"] in ("Rice, Flour & Staples", "Milk & Dairy Products") else 0.018
        disc = int(round(gross_rev * disc_rate * rng.uniform(0.7, 1.25)))
        net_sales = max(0, gross_rev - disc)
        ret_rate = 0.022 if p["category"] in ("Fruits & Vegetables", "Milk & Dairy Products") else 0.004
        ret_loss = int(round(units_30 * cost * ret_rate))
        cogs = units_30 * cost + ret_loss
        profit = net_sales - cogs
        margin_pct = round(profit / net_sales * 100, 1) if net_sales > 0 else 0.0
        sku_perf.append({
            "product_id": p["product_id"],
            "sku": p["sku"],
            "name": p["name"],
            "category": p["category"],
            "unit": p["unit"],
            "units_sold": units_30,
            "net_sales_inr": net_sales,
            "cogs_inr": cogs,
            "gross_profit_inr": profit,
            "margin_pct": margin_pct,
            "margin_change_pct": float(p.get("margin_shift", 0.0)),
            "discount_given_inr": disc,
            "return_loss_inr": ret_loss,
            "current_stock": p["current_stock"],
            "days_since_last_sale": p["days_since_last_sale"],
            "tied_up_capital_inr": p["stock_valuation_inr"],
            "status": p["status"],
            "days_of_cover": p["days_of_cover"],
        })

    # Exact 30-day authoritative store totals derived from the 90 SKUs
    exact_30d_sales = sum(x["net_sales_inr"] for x in sku_perf)
    exact_30d_cogs = sum(x["cogs_inr"] for x in sku_perf)
    exact_30d_profit = sum(x["gross_profit_inr"] for x in sku_perf)
    exact_30d_disc = sum(x["discount_given_inr"] for x in sku_perf)
    exact_30d_ret = sum(x["return_loss_inr"] for x in sku_perf)
    exact_30d_margin = exact_30d_profit / max(1, exact_30d_sales)

    # Generate 1,095 continuous daily rows across 3 full years (2023-12-31 .. 2026-12-29):
    #   Year 1 (2024): idx 0..364   (2023-12-31 .. 2024-12-29)
    #   Year 2 (2025): idx 365..729 (2024-12-30 .. 2025-12-29)
    #   Year 3 (2026): idx 730..1094 (2025-12-30 .. 2026-12-29)
    # Weekday weights reflective of a Kerala family supermarket (Fri-Sun strongest, Tue quietest)
    wd_weights = {0: 0.88, 1: 0.86, 2: 0.91, 3: 0.96, 4: 1.09, 5: 1.22, 6: 1.28}
    start_dt = date(2023, 12, 31)
    raw_daily_weights: list[tuple[date, float, str | None]] = []
    ar_noise = 0.0

    for idx in range(1095):
        dt = start_dt + timedelta(days=idx)
        iso = dt.isoformat()
        w = wd_weights[dt.weekday()]

        # Year-specific Onam / Diwali month shifts + Kerala monsoon seasonal curve
        if dt.year <= 2024:
            onam_aug, onam_sep, diwali_oct, diwali_nov = 0.97, 1.15, 1.06, 1.01
        elif dt.year == 2025:
            onam_aug, onam_sep, diwali_oct, diwali_nov = 1.01, 1.13, 1.07, 1.00
        else:
            onam_aug, onam_sep, diwali_oct, diwali_nov = 1.16, 0.98, 1.02, 1.06

        month_curve = {
            1: 1.01, 2: 0.92, 3: 0.98, 4: 1.04, 5: 1.00, 6: 0.91,
            7: 0.93, 8: onam_aug, 9: onam_sep, 10: diwali_oct, 11: diwali_nov, 12: 1.04,
        }[dt.month]
        w *= month_curve

        # Realistic 3-year compounding store growth curve (~8.5% Y1->Y2, ~10.5% Y2->Y3)
        if idx < 365:
            w *= 0.818 + (idx / 365.0) * 0.068
        elif idx < 730:
            w *= 0.892 + ((idx - 365) / 365.0) * 0.044

        # Payday / early-month grocery restocking wave (days 1-6) vs late-month compression
        if 1 <= dt.day <= 6:
            w *= 1.075
        elif 10 <= dt.day <= 12:
            w *= 1.025
        elif 22 <= dt.day <= 27:
            w *= 0.955

        # Occasional organic SW monsoon rain lull in Jun-Jul
        if dt.month in (6, 7) and rng.random() < 0.14:
            w *= rng.uniform(0.84, 0.91)

        fest = FESTIVAL_BY_DATE.get(iso)
        fest_name = fest[0] if fest else None
        if fest:
            w *= fest[1]

        # Post-Christmas Dec 26-29 realistic cooldown & staple stockout drag in Dec 2026
        if dt >= date(2026, 12, 26):
            w *= 0.71
        elif date(2025, 12, 26) <= dt <= date(2025, 12, 29):
            w *= 0.83
        elif date(2024, 12, 26) <= dt <= date(2024, 12, 29):
            w *= 0.85

        # Autocorrelated retail momentum AR(1) + smooth multi-cycle drift (no robotic identical repeats)
        ar_noise = 0.36 * ar_noise + rng.gauss(0.0, 0.046)
        wave = max(0.82, min(1.20, 1.0 + ar_noise + 0.028 * math.sin(idx * 0.37) + 0.015 * math.cos(idx * 0.13)))
        raw_daily_weights.append((dt, w * wave, fest_name))

    # Scale weights so the LAST 30 DAYS sum EXACTLY to exact_30d_sales
    last30_weight_sum = sum(x[1] for x in raw_daily_weights[-30:])
    scale_per_unit = exact_30d_sales / last30_weight_sum

    daily_1095d = []
    for idx, (dt, w, fest_name) in enumerate(raw_daily_weights):
        net = int(round(w * scale_per_unit))
        daily_1095d.append([dt, net, fest_name])

    residual = exact_30d_sales - sum(r[1] for r in daily_1095d[-30:])
    daily_1095d[-1][1] += residual

    ledger_1095_rows = []
    for idx, (dt, net, fest_name) in enumerate(daily_1095d):
        if idx < 1065:
            ratio = exact_30d_margin + rng.uniform(-0.006, 0.006)
            profit = int(round(net * ratio))
            cogs = net - profit
            disc = int(round(net * (exact_30d_disc / max(1, exact_30d_sales))))
            rets = int(round(net * (exact_30d_ret / max(1, exact_30d_sales))))
        else:
            share = net / max(1, exact_30d_sales)
            profit = int(round(exact_30d_profit * share))
            cogs = net - profit
            disc = int(round(exact_30d_disc * share))
            rets = int(round(exact_30d_ret * share))

        avg_basket = rng.randint(525, 595) if dt.weekday() < 4 else rng.randint(570, 640)
        if idx < 365:
            avg_basket -= 24  # Year 1 (2024) avg basket before inflation
        elif idx < 730:
            avg_basket -= 12  # Year 2 (2025) avg basket
        if fest_name:
            avg_basket += 62 if "Onam" in fest_name or "Uthradam" in fest_name or "Thiruvonam" in fest_name else 48
        bills = max(105, int(round(net / avg_basket)))

        if idx >= 365:
            prev_row = ledger_1095_rows[idx - 365]
            prev_y_sales = prev_row["net_sales_inr"]
            prev_y_bills = prev_row["bills_count"]
        else:
            prev_y_sales = int(round(net / rng.uniform(1.06, 1.10)))
            prev_y_bills = max(95, int(round(bills / rng.uniform(1.05, 1.09))))

        ledger_1095_rows.append({
            "date": dt.isoformat(),
            "label": f"{dt.day} {MONTH_ABBR[dt.month - 1]}",
            "month_key": f"{dt.year}-{dt.month:02d}",
            "month_label": f"{MONTH_ABBR[dt.month - 1]} {str(dt.year)[2:]}",
            "weekday": WEEKDAYS[dt.weekday()],
            "net_sales_inr": net,
            "cogs_inr": cogs,
            "gross_profit_inr": profit,
            "discount_inr": disc,
            "returns_inr": rets,
            "bills_count": bills,
            "avg_basket_inr": int(round(net / bills)),
            "prev_year_sales_inr": prev_y_sales,
            "prev_year_bills_count": prev_y_bills,
            "festival_name": fest_name,
        })

    # Reconcile exact 30d profit sum cleanly onto final day row
    last30_profit_diff = exact_30d_profit - sum(r["gross_profit_inr"] for r in ledger_1095_rows[-30:])
    ledger_1095_rows[-1]["gross_profit_inr"] += last30_profit_diff
    ledger_1095_rows[-1]["cogs_inr"] = ledger_1095_rows[-1]["net_sales_inr"] - ledger_1095_rows[-1]["gross_profit_inr"]

    year1_2024_rows = ledger_1095_rows[:365]    # 2023-12-31 .. 2024-12-29
    year2_2025_rows = ledger_1095_rows[365:730] # 2024-12-30 .. 2025-12-29
    ledger_rows = ledger_1095_rows[730:]        # 2025-12-30 .. 2026-12-29 (latest 365D)
    ledger_730_rows = ledger_1095_rows[365:]    # Latest 730D (2024-12-30 .. 2026-12-29)

    # Write daily-ledger-90d.json
    ledger_90d = [
        {
            "date": r["date"],
            "label": r["label"],
            "weekday": r["weekday"],
            "net_sales_inr": r["net_sales_inr"],
            "cogs_inr": r["cogs_inr"],
            "gross_profit_inr": r["gross_profit_inr"],
            "discount_inr": r["discount_inr"],
            "returns_inr": r["returns_inr"],
            "bills_count": r["bills_count"],
        }
        for r in ledger_rows[-90:]
    ]
    (MOCK_DIR / "daily-ledger-90d.json").write_text(json.dumps(ledger_90d, indent=2), encoding="utf-8")

    # Build monthly_series (2026 vs actual 2025 & 2024), monthly_series_24m, AND monthly_series_36m
    by_month_all: dict[str, list[dict]] = defaultdict(list)
    for r in ledger_1095_rows:
        if r["date"] >= "2024-01-01":
            by_month_all[r["month_key"]].append(r)

    fest_labels_all = {
        "2024-01": "Pongal / Makara Vilakku 24",
        "2024-03": "Maha Shivaratri / Easter 24",
        "2024-04": "Vishu & Eid al-Fitr 24",
        "2024-06": "Eid al-Adha 24",
        "2024-09": "Onam Harvest Peak 24",
        "2024-10": "Diwali Season 24",
        "2024-12": "Christmas Season 24",
        "2025-01": "Pongal / Makara Vilakku 25",
        "2025-02": "Maha Shivaratri 25",
        "2025-03": "Eid al-Fitr 25",
        "2025-04": "Vishu Festival 25",
        "2025-06": "Eid al-Adha 25",
        "2025-09": "Onam Harvest Peak 25",
        "2025-10": "Diwali Season 25",
        "2025-12": "Christmas Season 25",
        "2026-01": "Pongal / Makara Vilakku",
        "2026-03": "Eid al-Fitr",
        "2026-04": "Vishu Festival",
        "2026-08": "Onam Harvest Peak",
        "2026-10": "Vijayadashami",
        "2026-11": "Diwali Season",
        "2026-12": "Christmas Season",
    }

    monthly_series_36m = []
    for mk in sorted(by_month_all.keys()):
        rows = by_month_all[mk]
        yr, m_num = int(mk.split("-")[0]), int(mk.split("-")[1])
        monthly_series_36m.append({
            "month_key": mk,
            "month_label": f"{MONTH_ABBR[m_num - 1]} '{str(yr)[2:]}",
            "year": yr,
            "net_sales_inr": sum(x["net_sales_inr"] for x in rows),
            "gross_profit_inr": sum(x["gross_profit_inr"] for x in rows),
            "bills_count": sum(x["bills_count"] for x in rows),
            "festival_highlight": fest_labels_all.get(mk),
        })

    monthly_series_24m = [m for m in monthly_series_36m if m["year"] >= 2025]

    monthly_series = []
    for m_num in range(1, 13):
        mk_2026 = f"2026-{m_num:02d}"
        mk_2025 = f"2025-{m_num:02d}"
        mk_2024 = f"2024-{m_num:02d}"
        rows_26 = by_month_all.get(mk_2026, [])
        rows_25 = by_month_all.get(mk_2025, [])
        rows_24 = by_month_all.get(mk_2024, [])
        ms = sum(x["net_sales_inr"] for x in rows_26)
        mp = sum(x["gross_profit_inr"] for x in rows_26)
        mb = sum(x["bills_count"] for x in rows_26)
        pms = sum(x["net_sales_inr"] for x in rows_25)
        pmp = sum(x["gross_profit_inr"] for x in rows_25)
        pmb = sum(x["bills_count"] for x in rows_25)
        y24s = sum(x["net_sales_inr"] for x in rows_24)
        monthly_series.append({
            "month_key": mk_2026,
            "month_label": MONTH_ABBR[m_num - 1],
            "net_sales_inr": ms,
            "gross_profit_inr": mp,
            "bills_count": mb,
            "prev_year_sales_inr": pms,
            "prev_year_profit_inr": pmp,
            "prev_year_bills_count": pmb,
            "y2024_sales_inr": y24s,
            "festival_highlight": fest_labels_all.get(mk_2026),
            "yoy_sales_pct": round((ms - pms) / max(1, pms) * 100, 1),
            "yoy_traffic_pct": round((mb - pmb) / max(1, pmb) * 100, 1),
        })

    def split_buckets(source_rows: list[dict]):
        return {
            "weekday": [r for r in source_rows if not r["festival_name"] and r["weekday"] != "Sun"],
            "sunday": [r for r in source_rows if not r["festival_name"] and r["weekday"] == "Sun"],
            "vishu": [r for r in source_rows if r["festival_name"] and "Vishu" in r["festival_name"]],
            "onam": [r for r in source_rows if r["festival_name"] and any(k in r["festival_name"] for k in ("Onam", "Uthradam", "Thiruvonam", "Athapookkalam", "Avittom", "Atham", "Chothi", "Swathi", "Anizham", "Thriketta", "Moolam", "Pooradam", "Chathayam"))],
            "diwali": [r for r in source_rows if r["festival_name"] and "Diwali" in r["festival_name"]],
            "christmas": [r for r in source_rows if r["festival_name"] and "Christmas" in r["festival_name"]],
        }

    b3 = split_buckets(ledger_rows)
    b2 = split_buckets(year2_2025_rows)
    b1 = split_buckets(year1_2024_rows)
    base_wd_bills = sum(x["bills_count"] for x in b3["weekday"]) / max(1, len(b3["weekday"]))

    def bucket_stat(key: str, label: str, sub3: list[dict], sub2: list[dict], sub1: list[dict]) -> dict:
        n3, n2, n1 = max(1, len(sub3)), max(1, len(sub2)), max(1, len(sub1))
        avg_s = int(round(sum(x["net_sales_inr"] for x in sub3) / n3))
        avg_b = int(round(sum(x["bills_count"] for x in sub3) / n3))
        py_s = int(round(sum(x["net_sales_inr"] for x in sub2) / n2))
        py_b = int(round(sum(x["bills_count"] for x in sub2) / n2))
        y1_s = int(round(sum(x["net_sales_inr"] for x in sub1) / n1))
        return {
            "key": key,
            "label": label,
            "days": len(sub3),
            "avg_sales_inr": avg_s,
            "avg_bills_count": avg_b,
            "prev_year_avg_bills": py_b,
            "prev_year_avg_sales": py_s,
            "y2024_avg_sales": y1_s,
            "traffic_vs_normal_pct": 0 if key == "weekday" else round((avg_b - base_wd_bills) / max(1, base_wd_bills) * 100, 1),
            "yoy_traffic_pct": round((avg_b - py_b) / max(1, py_b) * 100, 1),
        }

    traffic_comparisons = [
        bucket_stat("weekday", "Normal Mon–Sat", b3["weekday"], b2["weekday"], b1["weekday"]),
        bucket_stat("sunday", "Regular Sunday", b3["sunday"], b2["sunday"], b1["sunday"]),
        bucket_stat("vishu", "Vishu Festival", b3["vishu"], b2["vishu"], b1["vishu"]),
        bucket_stat("onam", "Onam Harvest", b3["onam"], b2["onam"], b1["onam"]),
        bucket_stat("diwali", "Diwali Week", b3["diwali"], b2["diwali"], b1["diwali"]),
        bucket_stat("christmas", "Christmas Week", b3["christmas"], b2["christmas"], b1["christmas"]),
    ]

    ann_y1_sales = sum(r["net_sales_inr"] for r in year1_2024_rows)
    ann_y1_profit = sum(r["gross_profit_inr"] for r in year1_2024_rows)
    ann_y1_bills = sum(r["bills_count"] for r in year1_2024_rows)

    ann_py_sales = sum(r["net_sales_inr"] for r in year2_2025_rows)
    ann_py_profit = sum(r["gross_profit_inr"] for r in year2_2025_rows)
    ann_py_bills = sum(r["bills_count"] for r in year2_2025_rows)

    ann_sales = sum(r["net_sales_inr"] for r in ledger_rows)
    ann_profit = sum(r["gross_profit_inr"] for r in ledger_rows)
    ann_bills = sum(r["bills_count"] for r in ledger_rows)

    annual_doc = {
        "generated_at_ist": GENERATED_AT,
        "is_synthetic_demo": True,
        "store_name": "Malabar Fresh Mart (Kochi, Kerala)",
        "days_count": 365,
        "days_count_total": len(ledger_1095_rows),
        "date_range": {"start": ledger_rows[0]["date"], "end": ledger_rows[-1]["date"]},
        "full_2y_date_range": {"start": ledger_730_rows[0]["date"], "end": ledger_730_rows[-1]["date"]},
        "full_3y_date_range": {"start": ledger_1095_rows[0]["date"], "end": ledger_1095_rows[-1]["date"]},
        "annual_summary": {
            "net_sales_inr": ann_sales,
            "gross_profit_inr": ann_profit,
            "gross_margin_pct": round(ann_profit / max(1, ann_sales) * 100, 1),
            "total_bills_count": ann_bills,
            "avg_daily_bills": int(round(ann_bills / 365)),
            "prev_year_net_sales_inr": ann_py_sales,
            "prev_year_gross_profit_inr": ann_py_profit,
            "prev_year_bills_count": ann_py_bills,
            "yoy_sales_growth_pct": round((ann_sales - ann_py_sales) / max(1, ann_py_sales) * 100, 1),
            "yoy_profit_growth_pct": round((ann_profit - ann_py_profit) / max(1, ann_py_profit) * 100, 1),
            "yoy_traffic_growth_pct": round((ann_bills - ann_py_bills) / max(1, ann_py_bills) * 100, 1),
        },
        "two_year_summary": {
            "year1_label": "Year 2 (2025 · 365D)",
            "year1_range": f"{year2_2025_rows[0]['date']} to {year2_2025_rows[-1]['date']}",
            "year1_sales_inr": ann_py_sales,
            "year1_profit_inr": ann_py_profit,
            "year1_margin_pct": round(ann_py_profit / max(1, ann_py_sales) * 100, 1),
            "year1_bills_count": ann_py_bills,
            "year2_label": "Year 3 (2026 · 365D)",
            "year2_range": f"{ledger_rows[0]['date']} to {ledger_rows[-1]['date']}",
            "year2_sales_inr": ann_sales,
            "year2_profit_inr": ann_profit,
            "year2_margin_pct": round(ann_profit / max(1, ann_sales) * 100, 1),
            "year2_bills_count": ann_bills,
            "combined_2y_sales_inr": ann_py_sales + ann_sales,
            "combined_2y_profit_inr": ann_py_profit + ann_profit,
            "combined_2y_bills_count": ann_py_bills + ann_bills,
            "yoy_sales_growth_pct": round((ann_sales - ann_py_sales) / max(1, ann_py_sales) * 100, 1),
            "yoy_profit_growth_pct": round((ann_profit - ann_py_profit) / max(1, ann_py_profit) * 100, 1),
            "yoy_traffic_growth_pct": round((ann_bills - ann_py_bills) / max(1, ann_py_bills) * 100, 1),
        },
        "three_year_summary": {
            "y2024": {"label": "2024 (Year 1)", "sales_inr": ann_y1_sales, "profit_inr": ann_y1_profit, "bills_count": ann_y1_bills},
            "y2025": {"label": "2025 (Year 2)", "sales_inr": ann_py_sales, "profit_inr": ann_py_profit, "bills_count": ann_py_bills, "yoy_pct": round((ann_py_sales - ann_y1_sales) / max(1, ann_y1_sales) * 100, 1)},
            "y2026": {"label": "2026 (Year 3)", "sales_inr": ann_sales, "profit_inr": ann_profit, "bills_count": ann_bills, "yoy_pct": round((ann_sales - ann_py_sales) / max(1, ann_py_sales) * 100, 1)},
            "combined_3y_sales_inr": ann_y1_sales + ann_py_sales + ann_sales,
            "combined_3y_profit_inr": ann_y1_profit + ann_py_profit + ann_profit,
            "combined_3y_bills_count": ann_y1_bills + ann_py_bills + ann_bills,
            "cagr_3y_sales_pct": round((ann_sales / max(1, ann_y1_sales) - 1) * 100, 1),
        },
        "monthly_series": monthly_series,
        "monthly_series_24m": monthly_series_24m,
        "monthly_series_36m": monthly_series_36m,
        "traffic_comparisons": traffic_comparisons,
        "daily_ledger_365d": ledger_rows,
        "daily_ledger_730d": ledger_730_rows,
        "daily_ledger_1095d": ledger_1095_rows,
    }
    (MOCK_DIR / "annual-analytics-365d.json").write_text(json.dumps(annual_doc, indent=2), encoding="utf-8")

    # Category summary & expiring batches
    by_cat: dict[str, list[dict]] = defaultdict(list)
    for sp in sku_perf:
        by_cat[sp["category"]].append(sp)

    cat_perf = []
    for cat, rows in by_cat.items():
        cs = sum(x["net_sales_inr"] for x in rows)
        cp = sum(x["gross_profit_inr"] for x in rows)
        cu = sum(x["units_sold"] for x in rows)
        cat_perf.append({
            "category": cat,
            "net_sales_inr": cs,
            "gross_profit_inr": cp,
            "margin_pct": round(cp / max(1, cs) * 100, 1),
            "units_sold": cu,
            "share_pct": round(cs / max(1, exact_30d_sales) * 100, 1),
        })
    cat_perf.sort(key=lambda c: c["net_sales_inr"], reverse=True)

    # Refresh expiring_batches cleanly from items
    exp_batches = existing_inv.get("expiring_batches", [])
    item_by_id = {x["product_id"]: x for x in items}
    for b in exp_batches:
        p = item_by_id.get(b["product_id"])
        if p:
            b["stock_value_inr"] = int(b["quantity"] * p["purchase_cost_inr"])

    b_expired = [b for b in exp_batches if b["status"] == "expired" or b["days_to_expiry"] <= 0]
    b_0_3 = [b for b in exp_batches if 1 <= b["days_to_expiry"] <= 3]
    b_4_7 = [b for b in exp_batches if 4 <= b["days_to_expiry"] <= 7]
    b_8_14 = [b for b in exp_batches if 8 <= b["days_to_expiry"] <= 14]

    expiry_buckets = [
        {"bucket": "expired", "label": "Already Expired", "batch_count": len(b_expired), "value_inr": sum(b["stock_value_inr"] for b in b_expired)},
        {"bucket": "0-3d", "label": "Expiring 1–3d", "batch_count": len(b_0_3), "value_inr": sum(b["stock_value_inr"] for b in b_0_3)},
        {"bucket": "4-7d", "label": "Expiring 4–7d", "batch_count": len(b_4_7), "value_inr": sum(b["stock_value_inr"] for b in b_4_7)},
        {"bucket": "8-14d", "label": "Expiring 8–14d", "batch_count": len(b_8_14), "value_inr": sum(b["stock_value_inr"] for b in b_8_14)},
    ]

    low_count = sum(1 for x in items if x["status"] == "low_stock")
    stockout_count = sum(1 for x in items if x["status"] == "stockout_risk")
    slow_count = sum(1 for x in items if x["status"] == "slow_moving")
    dead_count = sum(1 for x in items if x["status"] == "dead_stock")
    slow_dead_val = sum(x["stock_valuation_inr"] for x in items if x["status"] in ("slow_moving", "dead_stock"))
    overstocked_count = sum(1 for x in items if x["status"] == "healthy" and x["days_of_cover"] >= 35)
    po_total = sum(x["suggested_purchase_qty"] * x["purchase_cost_inr"] for x in items)

    cat_breakdown = []
    for cat in [c["category"] for c in cat_perf]:
        c_items = [x for x in items if x["category"] == cat]
        c_batches = [b for b in exp_batches if b["category"] == cat and b["status"] == "expiring_soon"]
        cat_breakdown.append({
            "category": cat,
            "stock_valuation_inr": sum(x["stock_valuation_inr"] for x in c_items),
            "at_risk_value_inr": sum(x["stock_valuation_inr"] for x in c_items if x["status"] in ("stockout_risk", "slow_moving", "dead_stock")),
            "low_stock_count": sum(1 for x in c_items if x["status"] in ("low_stock", "stockout_risk")),
            "expiring_count": len(c_batches),
        })

    # Reconciled Recommendations
    within7_count = len(b_0_3) + len(b_4_7)
    within14_count = within7_count + len(b_8_14)
    expiring_val = sum(b["stock_value_inr"] for b in (b_0_3 + b_4_7 + b_8_14))
    rec_reorder = {
        "action_id": "rec_reorder_staples_dairy",
        "title": f"Reorder {stockout_count} stockout-risk items immediately",
        "category": "Smart Inventory",
        "observed": f"{stockout_count} high-velocity products (including Palakkad Matta Rice (5 kg) at {item_by_id['PRD-001']['current_stock']} {item_by_id['PRD-001']['unit']} and Milma Rich Milk) have Days of Cover below supplier lead time.",
        "supporting_data": [
            {"label": "Stockout-risk SKUs", "value": f"{stockout_count} products", "source_module": "Inventory"},
            {"label": "Low-stock SKUs", "value": f"{low_count} products", "source_module": "Inventory"},
            {"label": "Calculated PO budget", "value": fmt_inr(po_total), "source_module": "Inventory"},
        ],
        "why_it_matters": "Recent stockouts on core Rice & Dairy staples contributed directly to the post-Christmas 7-day sales dip as shoppers dropped partial baskets.",
        "recommended_action": f"Issue purchase orders today for the {stockout_count} critical SKUs using calculated Reorder Point quantities.",
        "expected_impact": "Restores lost staple & dairy availability across high-turn daily items (estimate).",
        "expected_impact_inr": 68500,
        "route": "/inventory?filter=stockout_risk",
        "status": "open",
    }
    rec_expiry = {
        "action_id": "rec_expiry_clearance",
        "title": f"Mark down {within14_count} batches expiring within 14 days",
        "category": "Expiry & Waste Prevention",
        "observed": f"{len(b_expired)} batches have already expired and {within7_count} batches expire within 7 days ({within14_count} total within 14 days).",
        "supporting_data": [
            {"label": "Expiring batch value (≤14d)", "value": fmt_inr(expiring_val), "source_module": "Inventory Batches"},
            {"label": "Expired batches to remove", "value": f"{len(b_expired)} batches", "source_module": "Inventory Batches"},
        ],
        "why_it_matters": "Dairy, bread, and chilled items lose 100% of value after expiry; moving 1–7 day batches to front shelves with a 15–20% markdown recovers cost.",
        "recommended_action": f"Quarantine {len(b_expired)} expired batches and run a Today Fresh Deal shelf tag on {within7_count} batches expiring within 7 days.",
        "expected_impact": f"Recovers ~{fmt_inr(int(round(expiring_val * 0.72)))} before write-off (estimate).",
        "expected_impact_inr": int(round(expiring_val * 0.72)),
        "route": "/inventory?filter=expiring",
        "status": "open",
    }
    rec_margin = {
        "action_id": "rec_margin_protection",
        "title": "Curb unapproved discounting on declining-margin staples",
        "category": "Profit Intelligence",
        "observed": f"30-day promo discounts reached {fmt_inr(exact_30d_disc)} and perishable spoilage/returns reached {fmt_inr(exact_30d_ret)}.",
        "supporting_data": [
            {"label": "30-day discount impact", "value": fmt_inr(exact_30d_disc), "source_module": "Profit Intelligence"},
            {"label": "30-day return/spoilage", "value": fmt_inr(exact_30d_ret), "source_module": "Profit Intelligence"},
            {"label": "30-day gross margin", "value": f"{round(exact_30d_margin * 100, 1)}%", "source_module": "Profit Intelligence"},
        ],
        "why_it_matters": "Flat percentage discounts on Rice and Coconut Oil compress low-margin staple profit without lifting unit volume.",
        "recommended_action": "Pause flat discounts on sub-15% margin staples; shift combos onto higher-margin bakery and snack pairings.",
        "expected_impact": f"Protects ~{fmt_inr(int(round(exact_30d_disc * 0.35)))}/month in gross margin (estimate).",
        "expected_impact_inr": int(round(exact_30d_disc * 0.35)),
        "route": "/profit",
        "status": "open",
    }
    rec_slow = {
        "action_id": "rec_slow_capital_release",
        "title": f"Pause reorders on {slow_count + dead_count} slow/dead & {overstocked_count} overstocked SKUs",
        "category": "Working Capital",
        "observed": f"{slow_count + dead_count} specialty items (including Almond Flour, Truffle Pretzels, Organic Quinoa) have 45–112 days without movement, locking {fmt_inr(slow_dead_val)} in working capital; {overstocked_count} active SKUs also hold 35+ days of stock.",
        "supporting_data": [
            {"label": "Slow/Dead capital locked", "value": fmt_inr(slow_dead_val), "source_module": "Inventory"},
            {"label": "Overstocked active SKUs", "value": f"{overstocked_count} products", "source_module": "Inventory"},
        ],
        "why_it_matters": "Excess inventory freezes cash needed for high-turn Rice, Milk, and Produce restocking. Released working capital frees cash flow (distinct from profit earned).",
        "recommended_action": "Set Purchase Order qty to 0 on slow/overstocked items and bundle slow specialty items near checkout at 20% off.",
        "expected_impact": f"Frees ~{fmt_inr(int(round(slow_dead_val * 0.78)))} of locked cash into working capital (estimate).",
        "expected_impact_inr": int(round(slow_dead_val * 0.78)),
        "route": "/inventory?filter=dead_stock",
        "status": "open",
    }

    inv_doc = {
        "generated_at_ist": GENERATED_AT,
        "currency": "INR",
        "data_quality": DATA_QUALITY,
        "summary": {
            "total_products": len(items),
            "total_stock_units": sum(x["current_stock"] for x in items),
            "total_stock_valuation_inr": sum(x["stock_valuation_inr"] for x in items),
            "low_stock_count": low_count,
            "stockout_risk_count": stockout_count,
            "approaching_expiry_count": within14_count,
            "expired_count": len(b_expired),
            "slow_moving_count": slow_count,
            "dead_stock_count": dead_count,
            "dead_stock_value_inr": slow_dead_val,
            "recommended_po_total_inr": po_total,
        },
        "category_breakdown": cat_breakdown,
        "expiry_buckets": expiry_buckets,
        "pagination": {
            "page": 1,
            "limit": 100,
            "total": len(items),
            "total_pages": 1,
            "has_next": False,
        },
        "items": items,
        "expiring_batches": exp_batches,
        "top_recommendation": rec_reorder,
    }
    (MOCK_DIR / "inventory-overview.json").write_text(json.dumps(inv_doc, indent=2), encoding="utf-8")

    # Overview summary (30d default, strictly consistent with ledger_rows[-30:] & ledger_rows[-60:-30])
    last30 = ledger_rows[-30:]
    prev30 = ledger_rows[-60:-30]
    p30_sales = sum(r["net_sales_inr"] for r in prev30)
    p30_profit = sum(r["gross_profit_inr"] for r in prev30)

    # Weekly series across the 90d ledger
    weeks: dict[str, dict] = {}
    for idx, r in enumerate(ledger_rows[-84:]):
        w_idx = idx // 7 + 1
        wk = f"W{w_idx}"
        if wk not in weeks:
            weeks[wk] = {"date_or_week": r["date"], "label": f"W{w_idx}", "net_sales_inr": 0, "gross_profit_inr": 0, "bills_count": 0}
        weeks[wk]["net_sales_inr"] += r["net_sales_inr"]
        weeks[wk]["gross_profit_inr"] += r["gross_profit_inr"]
        weeks[wk]["bills_count"] += r["bills_count"]

    best_prods = [
        {
            "product_id": x["product_id"],
            "sku": x["sku"],
            "name": x["name"],
            "category": x["category"],
            "unit": x["unit"],
            "units_sold": x["units_sold"],
            "net_sales_inr": x["net_sales_inr"],
            "gross_profit_inr": x["gross_profit_inr"],
            "margin_pct": x["margin_pct"],
        }
        for x in sorted(sku_perf, key=lambda r: r["net_sales_inr"], reverse=True)[:10]
    ]

    overview_doc = {
        "generated_at_ist": GENERATED_AT,
        "period": "30d",
        "store_name": "Malabar Fresh Mart (Kochi, Kerala)",
        "currency": "INR",
        "data_quality": DATA_QUALITY,
        "kpis": {
            "todays_sales_inr": ledger_rows[-1]["net_sales_inr"],
            "period_sales_inr": exact_30d_sales,
            "gross_profit_inr": exact_30d_profit,
            "gross_margin_pct": round(exact_30d_margin * 100, 1),
            "bills_count": sum(r["bills_count"] for r in last30),
            "avg_bill_value_inr": int(round(exact_30d_sales / max(1, sum(r["bills_count"] for r in last30)))),
            "sales_vs_previous_period_pct": round((exact_30d_sales - p30_sales) / max(1, p30_sales) * 100, 1),
            "profit_vs_previous_period_pct": round((exact_30d_profit - p30_profit) / max(1, p30_profit) * 100, 1),
        },
        "daily_revenue_series": [
            {"date_or_week": r["date"], "label": r["label"], "net_sales_inr": r["net_sales_inr"], "gross_profit_inr": r["gross_profit_inr"], "bills_count": r["bills_count"]}
            for r in last30
        ],
        "weekly_revenue_series": list(weeks.values()),
        "top_categories": cat_perf,
        "best_performing_products": best_prods,
        "top_recommendation": rec_reorder,
    }
    (MOCK_DIR / "overview-summary.json").write_text(json.dumps(overview_doc, indent=2), encoding="utf-8")

    # Profit Intelligence strictly reconciled
    top_profit_rows = sorted(
        [
            {
                "product_id": x["product_id"],
                "sku": x["sku"],
                "name": x["name"],
                "category": x["category"],
                "unit": x["unit"],
                "units_sold": x["units_sold"],
                "net_sales_inr": x["net_sales_inr"],
                "cogs_inr": x["cogs_inr"],
                "gross_profit_inr": x["gross_profit_inr"],
                "margin_pct": x["margin_pct"],
                "margin_change_pct": x["margin_change_pct"],
                "discount_given_inr": x["discount_given_inr"],
                "return_loss_inr": x["return_loss_inr"],
            }
            for x in sku_perf
        ],
        key=lambda r: r["gross_profit_inr"],
        reverse=True,
    )[:8]

    declining_rows = sorted(
        [
            {
                "product_id": x["product_id"],
                "sku": x["sku"],
                "name": x["name"],
                "category": x["category"],
                "unit": x["unit"],
                "units_sold": x["units_sold"],
                "net_sales_inr": x["net_sales_inr"],
                "cogs_inr": x["cogs_inr"],
                "gross_profit_inr": x["gross_profit_inr"],
                "margin_pct": x["margin_pct"],
                "margin_change_pct": min(-0.8, x["margin_change_pct"]) if x["margin_change_pct"] >= 0 else x["margin_change_pct"],
                "discount_given_inr": x["discount_given_inr"],
                "return_loss_inr": x["return_loss_inr"],
            }
            for x in sku_perf if x["margin_change_pct"] < 0
        ],
        key=lambda r: r["margin_change_pct"],
    )[:6]

    slow_cap_rows = [
        {
            "product_id": x["product_id"],
            "name": x["name"],
            "category": x["category"],
            "current_stock": x["current_stock"],
            "days_since_last_sale": x["days_since_last_sale"],
            "tied_up_capital_inr": x["stock_valuation_inr"],
            "suggested_clearance_action": (
                "Bundle with daily staples at 25% clearance discount and pause reorders."
                if x["days_since_last_sale"] >= 90
                else "Move to checkout display with 15% weekend combo offer; halt repeat POs."
            ),
        }
        for x in items if x["status"] in ("slow_moving", "dead_stock")
    ]

    profit_doc = {
        "generated_at_ist": GENERATED_AT,
        "period": "30d",
        "currency": "INR",
        "data_quality": DATA_QUALITY,
        "summary": {
            "net_sales_inr": exact_30d_sales,
            "cogs_inr": exact_30d_cogs,
            "gross_profit_inr": exact_30d_profit,
            "gross_margin_pct": round(exact_30d_margin * 100, 1),
            "discount_impact_inr": exact_30d_disc,
            "return_impact_inr": exact_30d_ret,
            "slow_moving_capital_inr": slow_dead_val,
        },
        "category_profits": cat_perf,
        "top_profit_products": top_profit_rows,
        "declining_margin_products": declining_rows,
        "slow_moving_capital": slow_cap_rows,
        "top_recommendation": rec_margin,
    }
    (MOCK_DIR / "profit-intelligence.json").write_text(json.dumps(profit_doc, indent=2), encoding="utf-8")

    # Forecast Demand cleanly tied to last actual 14d + weekday profile
    wd_buckets = defaultdict(list)
    for r in ledger_rows[-90:]:
        wd_buckets[r["weekday"]].append(r)

    weekday_pattern = [
        {
            "weekday": w,
            "avg_sales_inr": int(round(sum(x["net_sales_inr"] for x in wd_buckets[w]) / len(wd_buckets[w]))),
            "avg_bills": int(round(sum(x["bills_count"] for x in wd_buckets[w]) / len(wd_buckets[w]))),
        }
        for w in WEEKDAYS
    ]
    wd_map = {w["weekday"]: w["avg_sales_inr"] for w in weekday_pattern}
    avg_daily_base = sum(wd_map.values()) / 7.0

    hist_14 = [
        {"date": r["date"], "label": r["label"], "actual_inr": r["net_sales_inr"], "predicted_inr": None, "lower_bound_inr": None, "upper_bound_inr": None}
        for r in ledger_rows[-14:]
    ]

    def build_horizon(days_n: int):
        fut = []
        end_dt = date(2026, 12, 29)
        for d in range(1, days_n + 1):
            dt = end_dt + timedelta(days=d)
            wname = WEEKDAYS[dt.weekday()]
            pred = int(round(wd_map[wname] * (1.01 + 0.001 * min(14, d))))
            spread = 0.085 + d * 0.0035
            fut.append({
                "date": dt.isoformat(),
                "label": f"{dt.day} {MONTH_ABBR[dt.month - 1]}",
                "actual_inr": None,
                "predicted_inr": pred,
                "lower_bound_inr": int(round(pred * (1 - spread))),
                "upper_bound_inr": int(round(pred * (1 + spread))),
            })
        return hist_14 + fut

    s7 = build_horizon(7)
    s30 = build_horizon(30)
    tot7 = sum(x["predicted_inr"] for x in s7 if x["predicted_inr"] is not None)

    cat_forecasts = [
        {
            "category": c["category"],
            "historical_avg_daily_inr": int(round(c["net_sales_inr"] / 30)),
            "forecast_total_inr": int(round((c["net_sales_inr"] / exact_30d_sales) * tot7)),
            "change_pct": round((tot7 / 7 - avg_daily_base) / avg_daily_base * 100, 1),
        }
        for c in cat_perf
    ]

    forecast_doc = {
        "generated_at_ist": GENERATED_AT,
        "horizon": "7d",
        "category": "all",
        "currency": "INR",
        "data_quality": DATA_QUALITY,
        "total_forecast_inr": tot7,
        "accuracy": {
            "model_name": "Seasonal Holt-Winters + Day-of-Week Index (1,095-day / 3-Year Kerala POS calibration)",
            "history_days_used": 1095,
            "mape_pct": 6.1,
            "mae_inr": 5940,
            "confidence_level_pct": 90,
            "confidence_label": "High (1,095-day / 3-Year festival & weekday POS history)",
            "limitations": [
                "New-year post-holiday demand settles within 4–6 days; produce wholesale price swings widen bounds beyond 14 days.",
                "Stockouts on Rice and Milk suppress measured historical demand unless unfulfilled demand is added.",
            ],
        },
        "series": s7,
        "series_30d": s30,
        "category_forecasts": cat_forecasts,
        "weekday_pattern": weekday_pattern,
        "product_options": [
            {
                "product_id": x["product_id"],
                "name": x["name"],
                "category": x["category"],
                "unit": x["unit"],
                "current_stock": x["current_stock"],
                "avg_daily_demand": x["avg_daily_demand"],
            }
            for x in items
        ],
        "top_recommendation": rec_reorder,
    }
    (MOCK_DIR / "forecast-demand.json").write_text(json.dumps(forecast_doc, indent=2), encoding="utf-8")

    # Advisor Recommendations
    advisor_doc = {
        "generated_at_ist": GENERATED_AT,
        "ai_engine": "analytics_fallback",
        "is_fallback": True,
        "data_quality": DATA_QUALITY,
        "recommendations": [rec_reorder, rec_expiry, rec_margin, rec_slow],
        "decision_log": [
            {
                "decision_id": "dec_001",
                "action_id": "rec_prev_milk_buffer",
                "title": "Increase Milma Rich Milk morning safety stock from 40 to 60 packs",
                "decision": "accept",
                "status": "accepted",
                "note": "Adjusted with Milma morning van route at 5:30 AM.",
                "recorded_at_ist": "2026-12-26T09:10:00+05:30",
                "expected_impact_inr": 18500,
            }
        ],
    }
    (MOCK_DIR / "advisor-recommendations.json").write_text(json.dumps(advisor_doc, indent=2), encoding="utf-8")

    last7_sales = sum(r["net_sales_inr"] for r in ledger_rows[-7:])
    prev7_sales = sum(r["net_sales_inr"] for r in ledger_rows[-14:-7])
    w7_pct = round((last7_sales - prev7_sales) / prev7_sales * 100, 1)
    y_sales = ledger_rows[-2]["net_sales_inr"]
    t_sales = ledger_rows[-1]["net_sales_inr"]
    print("CALIBRATED SUCCESSFULLY")
    print("30d Sales == Profit Sales:", exact_30d_sales, profit_doc["summary"]["net_sales_inr"])
    print("Today vs Yesterday:", t_sales, y_sales, f"({round((t_sales - y_sales)/y_sales*100, 1)}%)")
    print("Last 7d vs Prev 7d:", last7_sales, prev7_sales, f"({w7_pct}%)")
    print("Statuses:", {s: sum(1 for i in items if i["status"] == s) for s in sorted(set(i["status"] for i in items))})
    print("Overstocked (>=35d active):", overstocked_count)
    print("Stock val vs PO total:", inv_doc["summary"]["total_stock_valuation_inr"], po_total)
    best_m = max(monthly_series, key=lambda m: m["net_sales_inr"])
    weak_m = min(monthly_series, key=lambda m: m["net_sales_inr"])
    print("Strongest month:", best_m["month_label"], best_m["net_sales_inr"], "| Weakest month:", weak_m["month_label"], weak_m["net_sales_inr"])


if __name__ == "__main__":
    main()
