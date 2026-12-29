from __future__ import annotations

import csv
import io
import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import delete
from sqlalchemy.orm import Session

from ..models import BasketPair, Batch, Customer, DailyLedger, Dataset, Product
from ..time_utils import format_label, now_ist_iso, parse_date, parse_datetime_ist, weekday_short

ALLOWED_UNITS = {"kg", "g", "litre", "ml", "piece", "packet", "box"}

FIELD_CANDIDATES: dict[str, list[str]] = {
    "bill_id": ["bill_id", "bill", "invoice", "receipt", "order_id"],
    "sale_datetime": ["sale_datetime", "datetime", "date_time", "timestamp", "sale_date", "date"],
    "product_id": ["product_id", "item_id", "prod_id", "product_code", "item_code"],
    "sku": ["sku", "barcode", "ean", "upc", "barcode_sku"],
    "product_name": ["product_name", "item_name", "name", "description", "product"],
    "category": ["category", "cat", "department", "dept"],
    "unit": ["unit", "uom", "measure"],
    "quantity": ["quantity", "qty", "units", "sold_qty"],
    "purchase_cost_inr": ["purchase_cost", "cost", "buy_price", "purchase_price", "purchase"],
    "unit_selling_price_inr": ["unit_selling_price", "selling_price", "price", "mrp", "rate"],
    "discount_inr": ["discount", "disc"],
    "return_quantity": ["return_quantity", "return_qty", "returns", "return"],
    "current_stock": ["current_stock", "stock", "inventory", "on_hand"],
    "supplier": ["supplier_name", "supplier", "vendor", "distributor"],
    "lead_time_days": ["lead_time_days", "lead_time", "leadtime", "lead"],
    "batch_no": ["batch_no", "batch", "lot"],
    "expiry_date": ["expiry_date", "expiry", "exp", "best_before"],
    "customer_id": ["customer_id", "customer", "cust", "loyalty_id"],
}

REQUIRED_FIELDS = [
    "bill_id",
    "sale_datetime",
    "product_id",
    "product_name",
    "category",
    "unit",
    "quantity",
    "purchase_cost_inr",
    "unit_selling_price_inr",
    "current_stock",
]

PERISHABLE_HINTS = (
    "milk",
    "dairy",
    "curd",
    "paneer",
    "bread",
    "bakery",
    "fruit",
    "vegetable",
    "produce",
    "frozen",
    "refrigerated",
    "tomato",
    "banana",
    "avocado",
    "carrot",
    "ginger",
)


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(text).strip().lower()).strip("_")


def parse_float(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace("₹", "").replace("rs.", "").replace("rs", "")
    if not text:
        return default
    try:
        return float(text)
    except ValueError:
        match = re.search(r"-?\d+(?:\.\d+)?", text)
        return float(match.group(0)) if match else default


def parse_int(value: Any, default: int = 0) -> int:
    return int(round(parse_float(value, float(default))))


def normalize_unit(value: str) -> str:
    u = _norm(value)
    if not u:
        return "piece"
    mapping = {
        "kgs": "kg",
        "kilogram": "kg",
        "kilograms": "kg",
        "gram": "g",
        "grams": "g",
        "gm": "g",
        "gms": "g",
        "l": "litre",
        "ltr": "litre",
        "liter": "litre",
        "liters": "litre",
        "litres": "litre",
        "millilitre": "ml",
        "millilitre": "ml",
        "milliliter": "ml",
        "pcs": "piece",
        "pc": "piece",
        "nos": "piece",
        "no": "piece",
        "each": "piece",
        "pkt": "packet",
        "pack": "packet",
        "packets": "packet",
        "box": "box",
        "boxes": "box",
    }
    u = mapping.get(u, u)
    return u if u in ALLOWED_UNITS else "piece"


def suggest_mapping(headers: list[str]) -> dict[str, str]:
    normalized = {h: _norm(h) for h in headers}
    used: set[str] = set()
    mapping: dict[str, str] = {}

    # First pass: exact normalized matches.
    for field, candidates in FIELD_CANDIDATES.items():
        for cand in candidates:
            for header, norm in normalized.items():
                if header in used:
                    continue
                if norm == cand:
                    mapping[field] = header
                    used.add(header)
                    break
            if field in mapping:
                break

    # Second pass: token/substring matches.
    for field, candidates in FIELD_CANDIDATES.items():
        if field in mapping:
            continue
        best: tuple[int, str] | None = None
        for header, norm in normalized.items():
            if header in used:
                continue
            for idx, cand in enumerate(candidates):
                if cand in norm or norm in cand:
                    score = len(cand) * 10 - idx
                    if best is None or score > best[0]:
                        best = (score, header)
        if best is not None:
            mapping[field] = best[1]
            used.add(best[1])

    return mapping


def detect_unsupported_fields(headers: list[str], mapping: dict[str, str]) -> list[dict[str, str]]:
    mapped = set(mapping.values())
    return [
        {
            "column_name": h,
            "reason": "Extra POS column preserved safely in raw import; not used in numerical formulas.",
        }
        for h in headers
        if h not in mapped
    ]


def parse_uploaded_file(filename: str, content: bytes) -> tuple[list[str], list[dict[str, str]], str]:
    lower = filename.lower()
    if lower.endswith(".csv") or lower.endswith(".txt"):
        text = None
        for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
            try:
                text = content.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise ValueError("Unable to decode CSV file. Please upload UTF-8 encoded CSV.")
        reader = csv.reader(io.StringIO(text))
        all_rows = [row for row in reader if any(str(cell).strip() for cell in row)]
        if not all_rows:
            raise ValueError("Uploaded CSV file is empty.")
        headers = [str(h).strip() for h in all_rows[0]]
        rows: list[dict[str, str]] = []
        for raw in all_rows[1:]:
            row = {headers[i]: (str(raw[i]).strip() if i < len(raw) else "") for i in range(len(headers))}
            rows.append(row)
        if not rows:
            raise ValueError("Uploaded CSV file has headers but no data rows.")
        return headers, rows, "csv"

    if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        try:
            wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception as exc:  # noqa: BLE001
            raise ValueError(f"Unable to read Excel workbook: {exc}") from exc
        ws = wb.active
        values = list(ws.iter_rows(values_only=True))
        wb.close()
        values = [r for r in values if any(c is not None and str(c).strip() for c in r)]
        if not values:
            raise ValueError("Uploaded Excel file is empty.")
        headers = [str(c).strip() if c is not None else f"column_{i + 1}" for i, c in enumerate(values[0])]
        rows = []
        for raw in values[1:]:
            row = {headers[i]: ("" if i >= len(raw) or raw[i] is None else str(raw[i]).strip()) for i in range(len(headers))}
            rows.append(row)
        if not rows:
            raise ValueError("Uploaded Excel file has headers but no data rows.")
        return headers, rows, "xlsx"

    if lower.endswith(".xls"):
        raise ValueError("Legacy .xls format is not supported. Please save the file as .xlsx or .csv and upload again.")

    raise ValueError("Unsupported file type. Please upload a .csv or .xlsx file.")


def _get(row: dict[str, str], mapping: dict[str, str], field: str) -> str:
    col = mapping.get(field)
    if not col:
        return ""
    return str(row.get(col, "") or "").strip()


def _is_perishable(category: str, name: str) -> bool:
    text = f"{category} {name}".lower()
    return any(hint in text for hint in PERISHABLE_HINTS)


def normalize_rows_to_tables(db: Session, dataset: Dataset, mapping: dict[str, str], rows: list[dict[str, str]]) -> None:
    """Rebuild all derived analytics tables for a dataset from preserved raw rows."""
    ds_id = dataset.dataset_id
    for model in (DailyLedger, Product, Batch, Customer, BasketPair):
        db.execute(delete(model).where(model.dataset_id == ds_id))

    parsed: list[dict[str, Any]] = []
    valid_dates: list[date] = []
    for idx, row in enumerate(rows):
        sale_dt = parse_datetime_ist(_get(row, mapping, "sale_datetime"))
        sale_date = sale_dt.date() if sale_dt else parse_date(_get(row, mapping, "sale_datetime"))
        if sale_date is not None:
            valid_dates.append(sale_date)
        parsed.append({"idx": idx, "row": row, "sale_date": sale_date, "sale_dt": sale_dt})

    fallback_date = max(valid_dates) if valid_dates else date.today()
    start_date = min(valid_dates) if valid_dates else fallback_date
    end_date = max(valid_dates) if valid_dates else fallback_date
    days_span = max(1, (end_date - start_date).days + 1)

    ledger: dict[str, dict[str, Any]] = {}
    ledger_bills: dict[str, set[str]] = defaultdict(set)
    products: dict[str, dict[str, Any]] = {}
    product_last_sale: dict[str, date] = {}
    product_expiry: dict[str, date] = {}
    batches: dict[tuple[str, str, str], dict[str, Any]] = {}
    customers: dict[str, dict[str, Any]] = {}
    bill_items: dict[str, set[str]] = defaultdict(set)
    bill_totals: dict[str, float] = defaultdict(float)
    total_bills: set[str] = set()
    identified_bills: set[str] = set()

    for entry in parsed:
        row = entry["row"]
        idx = entry["idx"]
        sale_date: date = entry["sale_date"] or fallback_date
        date_str = sale_date.isoformat()

        bill_id = _get(row, mapping, "bill_id") or f"BILL-{idx + 1}"
        product_id = _get(row, mapping, "product_id") or _get(row, mapping, "sku") or f"PRD-{idx + 1}"
        product_name = _get(row, mapping, "product_name") or product_id
        category = _get(row, mapping, "category") or "Uncategorized"
        sku = _get(row, mapping, "sku") or product_id
        unit = normalize_unit(_get(row, mapping, "unit"))
        qty = max(0.0, parse_float(_get(row, mapping, "quantity"), 1.0))
        return_qty = max(0.0, parse_float(_get(row, mapping, "return_quantity"), 0.0))
        cost = max(0, parse_int(_get(row, mapping, "purchase_cost_inr"), 0))
        price = max(0, parse_int(_get(row, mapping, "unit_selling_price_inr"), 0))
        discount = max(0, parse_int(_get(row, mapping, "discount_inr"), 0))
        current_stock = max(0.0, parse_float(_get(row, mapping, "current_stock"), 0.0))
        supplier = _get(row, mapping, "supplier") or "Local Supplier"
        lead_time = max(1, parse_int(_get(row, mapping, "lead_time_days"), 2))
        batch_no = _get(row, mapping, "batch_no")
        expiry = parse_date(_get(row, mapping, "expiry_date"))
        customer_id = _get(row, mapping, "customer_id")

        net_sales = int(round(max(0.0, qty * price - discount - return_qty * price)))
        cogs = int(round(max(0.0, qty - return_qty) * cost))
        gross_profit = net_sales - cogs
        return_loss = int(round(return_qty * cost))

        # Daily ledger
        day = ledger.setdefault(
            date_str,
            {
                "date": date_str,
                "label": format_label(sale_date),
                "weekday": weekday_short(sale_date),
                "net_sales_inr": 0,
                "cogs_inr": 0,
                "gross_profit_inr": 0,
                "discount_inr": 0,
                "returns_inr": 0,
                "bills_count": 0,
            },
        )
        day["net_sales_inr"] += net_sales
        day["cogs_inr"] += cogs
        day["gross_profit_inr"] += gross_profit
        day["discount_inr"] += discount
        day["returns_inr"] += int(round(return_qty * price))
        ledger_bills[date_str].add(bill_id)
        total_bills.add(bill_id)
        if customer_id:
            identified_bills.add(bill_id)

        # Products
        prod = products.setdefault(
            product_id,
            {
                "product_id": product_id,
                "sku": sku,
                "name": product_name,
                "category": category,
                "unit": unit,
                "current_stock": current_stock,
                "supplier_name": supplier,
                "supplier_lead_time_days": lead_time,
                "purchase_cost_inr": cost,
                "selling_price_inr": price,
                "units_sold": 0.0,
                "net_sales_inr": 0,
                "cogs_inr": 0,
                "gross_profit_inr": 0,
                "discount_given_inr": 0,
                "return_loss_inr": 0,
                "expiry_tracking": False,
            },
        )
        prod["units_sold"] += max(0.0, qty - return_qty)
        prod["net_sales_inr"] += net_sales
        prod["cogs_inr"] += cogs
        prod["gross_profit_inr"] += gross_profit
        prod["discount_given_inr"] += discount
        prod["return_loss_inr"] += return_loss
        prod["current_stock"] = max(prod["current_stock"], current_stock)
        prod["supplier_lead_time_days"] = max(prod["supplier_lead_time_days"], lead_time)
        if cost > 0:
            prod["purchase_cost_inr"] = cost
        if price > 0:
            prod["selling_price_inr"] = price
        if expiry is not None:
            prod["expiry_tracking"] = True
            if product_id not in product_expiry or expiry < product_expiry[product_id]:
                product_expiry[product_id] = expiry
        elif _is_perishable(category, product_name):
            prod["expiry_tracking"] = True
        product_last_sale[product_id] = max(product_last_sale.get(product_id, sale_date), sale_date)

        # Batches
        if batch_no or expiry is not None:
            exp_str = expiry.isoformat() if expiry else end_date.isoformat()
            key = (product_id, batch_no or f"BAT-{product_id}", exp_str)
            batch = batches.setdefault(
                key,
                {
                    "product_id": product_id,
                    "product_name": product_name,
                    "category": category,
                    "batch_no": batch_no or f"BAT-{product_id}",
                    "expiry_date": exp_str,
                    "quantity": 0.0,
                    "unit": unit,
                    "stock_value_inr": 0,
                },
            )
            batch["quantity"] = max(batch["quantity"], current_stock or qty)
            batch["stock_value_inr"] = int(round(batch["quantity"] * cost))

        # Customers
        if customer_id:
            cust = customers.setdefault(
                customer_id,
                {
                    "customer_id": customer_id,
                    "bills": set(),
                    "total_spend_inr": 0,
                    "category_spend": defaultdict(float),
                    "first_visit": sale_date,
                    "last_visit": sale_date,
                },
            )
            cust["bills"].add(bill_id)
            cust["total_spend_inr"] += net_sales
            cust["category_spend"][category] += net_sales
            cust["first_visit"] = min(cust["first_visit"], sale_date)
            cust["last_visit"] = max(cust["last_visit"], sale_date)

        # Basket
        bill_items[bill_id].add(product_name)
        bill_totals[bill_id] += net_sales

    # Persist daily ledger
    for day in ledger.values():
        day["bills_count"] = len(ledger_bills[day["date"]])
        db.add(DailyLedger(dataset_id=ds_id, **day))

    # Persist products
    for product_id, prod in products.items():
        avg_daily = prod["units_sold"] / days_span
        lead = prod["supplier_lead_time_days"]
        safety = max(1.0, round(avg_daily * 2, 1)) if avg_daily > 0 else 0.0
        minimum = max(1.0, round(avg_daily * lead * 0.5, 1)) if avg_daily > 0 else 0.0
        last_sale = product_last_sale.get(product_id, end_date)
        days_since = max(0, (end_date - last_sale).days)
        nearest = product_expiry.get(product_id)
        net_sales = prod["net_sales_inr"]
        cogs = prod["cogs_inr"]
        margin = ((net_sales - cogs) / net_sales * 100) if net_sales > 0 else 0.0
        # Estimate margin shift from discount + return pressure.
        margin_change = -round((prod["discount_given_inr"] + prod["return_loss_inr"]) / max(1, net_sales) * 100, 1)
        db.add(
            Product(
                dataset_id=ds_id,
                product_id=product_id,
                sku=prod["sku"],
                name=prod["name"],
                category=prod["category"],
                unit=prod["unit"],
                current_stock=prod["current_stock"],
                minimum_stock=minimum,
                stock_in_transit=0.0,
                avg_daily_demand=round(avg_daily, 2),
                supplier_name=prod["supplier_name"],
                supplier_lead_time_days=lead,
                safety_stock=safety,
                purchase_cost_inr=prod["purchase_cost_inr"],
                selling_price_inr=prod["selling_price_inr"],
                expiry_tracking=bool(prod["expiry_tracking"]),
                nearest_expiry_date=nearest.isoformat() if nearest else None,
                days_since_last_sale=days_since,
                margin_shift=margin_change,
                units_sold=round(prod["units_sold"], 2),
                net_sales_inr=net_sales,
                cogs_inr=cogs,
                gross_profit_inr=prod["gross_profit_inr"],
                discount_given_inr=prod["discount_given_inr"],
                return_loss_inr=prod["return_loss_inr"],
                margin_change_pct=margin_change,
            )
        )

    # Persist batches
    for idx, batch in enumerate(batches.values(), start=1):
        db.add(
            Batch(
                dataset_id=ds_id,
                batch_id=f"BAT-{idx:03d}",
                batch_no=batch["batch_no"],
                product_id=batch["product_id"],
                product_name=batch["product_name"],
                category=batch["category"],
                quantity=round(batch["quantity"], 2),
                unit=batch["unit"],
                expiry_date=batch["expiry_date"],
                stock_value_inr=batch["stock_value_inr"],
            )
        )

    # Persist customers and compute RFM-like segments
    customer_rows: list[dict[str, Any]] = []
    for cid, cust in customers.items():
        visits = len(cust["bills"])
        total_spend = int(cust["total_spend_inr"])
        avg_bill = int(round(total_spend / max(1, visits)))
        days_since = max(0, (end_date - cust["last_visit"]).days)
        favorite = max(cust["category_spend"].items(), key=lambda kv: kv[1])[0] if cust["category_spend"] else "Uncategorized"
        if days_since > 30:
            segment = "Inactive (30+ Days Away)"
        elif (cust["first_visit"] - start_date).days >= max(0, days_span - 30) and visits <= 2:
            segment = "New Walk-In Loyalty Members"
        elif visits >= 8:
            segment = "Regular Weekly Families"
        else:
            segment = "Daily Fresh & Dairy Shoppers"
        digits = re.sub(r"\D", "", cid)
        phone = cid if cid.startswith("+") else (f"+91{digits[-10:]}" if len(digits) >= 10 else f"+91{digits or '0000000000'}")
        row = {
            "customer_id": cid,
            "name": f"Customer {cid}",
            "phone_e164": phone,
            "segment": segment,
            "visits_90d": visits,
            "total_spend_inr": total_spend,
            "avg_bill_inr": avg_bill,
            "days_since_last_visit": days_since,
            "favorite_category": favorite,
            "first_visit_date": cust["first_visit"].isoformat(),
            "last_visit_date": cust["last_visit"].isoformat(),
        }
        customer_rows.append(row)
        db.add(Customer(dataset_id=ds_id, **row))

    # Customer summary & segments
    total_customers = len(customer_rows)
    total_spend_all = sum(c["total_spend_inr"] for c in customer_rows)
    total_visits = sum(c["visits_90d"] for c in customer_rows)
    new_cutoff = end_date.toordinal() - 30
    new_customers = sum(1 for c in customer_rows if date.fromisoformat(c["first_visit_date"]).toordinal() >= new_cutoff)
    inactive = sum(1 for c in customer_rows if c["days_since_last_visit"] > 30)
    repeat = sum(1 for c in customer_rows if c["visits_90d"] > 1)
    coverage = round(len(identified_bills) / max(1, len(total_bills)) * 100, 1)
    segment_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for c in customer_rows:
        segment_map[c["segment"]].append(c)
    segments = []
    for idx, (name, members) in enumerate(segment_map.items(), start=1):
        rev = sum(m["total_spend_inr"] for m in members)
        visits = sum(m["visits_90d"] for m in members)
        segments.append(
            {
                "segment_id": f"seg_{idx}_{_norm(name)}",
                "name": name,
                "customer_count": len(members),
                "share_pct": round(len(members) / max(1, total_customers) * 100, 1),
                "revenue_inr": rev,
                "avg_bill_value_inr": int(round(rev / max(1, visits))),
                "avg_frequency_30d": round(visits / max(1, len(members)) * (30 / max(1, days_span)), 1),
                "description": f"{name} identified from uploaded POS loyalty records.",
            }
        )
    segments.sort(key=lambda s: s["revenue_inr"], reverse=True)
    customer_meta = {
        "customer_data_available": total_customers > 0,
        "customer_coverage_pct": coverage,
        "summary": {
            "total_identified_customers": total_customers,
            "repeat_customers": repeat,
            "new_customers": new_customers,
            "inactive_customers": inactive,
            "avg_purchase_frequency_30d": round(total_visits / max(1, total_customers) * (30 / max(1, days_span)), 1),
            "avg_purchase_value_inr": int(round(total_spend_all / max(1, total_visits))),
        },
        "segments": segments,
    }

    # Market-basket associations (top pairs by confidence)
    item_counts = Counter()
    for items in bill_items.values():
        for item in items:
            item_counts[item] += 1
    top_items = {name for name, _ in item_counts.most_common(40)}
    pair_counts: Counter[tuple[str, str]] = Counter()
    for items in bill_items.values():
        filtered = sorted(i for i in items if i in top_items)
        for i in range(len(filtered)):
            for j in range(i + 1, len(filtered)):
                pair_counts[(filtered[i], filtered[j])] += 1
    total_bill_count = max(1, len(bill_items))
    pairs = []
    for (a, b), co in pair_counts.most_common(12):
        if co < 2:
            continue
        count_a = item_counts[a]
        count_b = item_counts[b]
        support = round(co / total_bill_count * 100, 1)
        confidence = round(co / max(1, count_a) * 100, 1)
        lift = round((co / max(1, count_a)) / max(1e-9, count_b / total_bill_count), 2)
        pairs.append(
            {
                "pair_id": f"mb_{len(pairs) + 1}",
                "item_a": a,
                "item_b": b,
                "co_occurrence_bills": co,
                "support_pct": support,
                "confidence_pct": confidence,
                "lift": lift,
                "merchandising_tip": f"Place {a} and {b} near each other to lift basket value.",
            }
        )
    pairs.sort(key=lambda p: (p["confidence_pct"], p["lift"]), reverse=True)
    for pair in pairs[:8]:
        db.add(BasketPair(dataset_id=ds_id, **pair))

    # Dataset metadata
    dataset.date_start = start_date.isoformat()
    dataset.date_end = end_date.isoformat()
    dataset.product_count = len(products)
    dataset.customer_meta = customer_meta
    db.commit()


def compute_quality_checks(
    rows: list[dict[str, str]],
    headers: list[str],
    mapping: dict[str, str],
    unsupported_fields: list[dict[str, str]],
) -> tuple[list[dict[str, Any]], list[str], int, str, str]:
    row_count = len(rows)
    missing_required = [f for f in REQUIRED_FIELDS if not mapping.get(f)]
    invalid_dates = 0
    invalid_cost_price = 0
    missing_customer = 0
    missing_expiry_perishable = 0
    missing_core_values = 0

    for row in rows:
        if parse_datetime_ist(_get(row, mapping, "sale_datetime")) is None and parse_date(_get(row, mapping, "sale_datetime")) is None:
            invalid_dates += 1
        cost = parse_float(_get(row, mapping, "purchase_cost_inr"), 0)
        price = parse_float(_get(row, mapping, "unit_selling_price_inr"), 0)
        if cost <= 0 or price <= 0:
            invalid_cost_price += 1
        if not _get(row, mapping, "customer_id"):
            missing_customer += 1
        name = _get(row, mapping, "product_name")
        category = _get(row, mapping, "category")
        if not name or not category or not _get(row, mapping, "quantity"):
            missing_core_values += 1
        expiry = _get(row, mapping, "expiry_date")
        if _is_perishable(category, name) and not expiry:
            missing_expiry_perishable += 1

    checks: list[dict[str, Any]] = []
    checks.append(
        {
            "check_id": "chk_required_fields",
            "label": "Required Supermarket Columns Mapped",
            "status": "pass" if not missing_required else "fail",
            "affected_rows": row_count if missing_required else 0,
            "details": (
                "All required POS fields are mapped."
                if not missing_required
                else f"Missing required mappings: {', '.join(missing_required)}."
            ),
        }
    )
    checks.append(
        {
            "check_id": "chk_ist_dates",
            "label": "IST Sale Date & Time Parsing",
            "status": "pass" if invalid_dates == 0 else ("warn" if invalid_dates < max(1, row_count * 0.1) else "fail"),
            "affected_rows": invalid_dates,
            "details": (
                f"All {row_count:,} POS bill lines parsed in Asia/Kolkata (+05:30)."
                if invalid_dates == 0
                else f"{invalid_dates:,} rows have unparseable sale dates; preserved in raw import and grouped by dataset end date."
            ),
        }
    )
    checks.append(
        {
            "check_id": "chk_cost_price",
            "label": "Purchase Cost & Selling Price Present",
            "status": "pass" if invalid_cost_price == 0 else ("warn" if invalid_cost_price < max(1, row_count * 0.15) else "fail"),
            "affected_rows": invalid_cost_price,
            "details": (
                "All rows have valid purchase cost and selling price in INR."
                if invalid_cost_price == 0
                else f"{invalid_cost_price:,} rows have missing or zero cost/price; profit metrics treat them as zero."
            ),
        }
    )
    checks.append(
        {
            "check_id": "chk_batches",
            "label": "Batch-Level Expiry Coverage (Perishables)",
            "status": "pass" if missing_expiry_perishable == 0 else "warn",
            "affected_rows": missing_expiry_perishable,
            "details": (
                "Perishable rows include batch expiry dates."
                if missing_expiry_perishable == 0
                else f"{missing_expiry_perishable:,} perishable rows lack expiry dates; expiry alerts exclude them."
            ),
        }
    )
    checks.append(
        {
            "check_id": "chk_cust_id",
            "label": "Customer Loyalty ID Coverage",
            "status": "pass" if missing_customer == 0 else "warn",
            "affected_rows": missing_customer,
            "details": (
                "All rows include a customer loyalty ID."
                if missing_customer == 0
                else f"{round(missing_customer / max(1, row_count) * 100)}% of walk-in bills lack customer phone/ID; RFM uses identified bills only."
            ),
        }
    )
    checks.append(
        {
            "check_id": "chk_core_values",
            "label": "Product Name, Category & Quantity Present",
            "status": "pass" if missing_core_values == 0 else "warn",
            "affected_rows": missing_core_values,
            "details": (
                "All rows include product name, category, and quantity."
                if missing_core_values == 0
                else f"{missing_core_values:,} rows have missing product/category/quantity values."
            ),
        }
    )

    score = 100
    score -= len(missing_required) * 10
    if invalid_dates:
        score -= min(20, 5 + int(invalid_dates / max(1, row_count) * 20))
    if invalid_cost_price:
        score -= min(20, 5 + int(invalid_cost_price / max(1, row_count) * 20))
    if missing_customer:
        score -= 5
    if missing_expiry_perishable:
        score -= 5
    if missing_core_values:
        score -= 5
    score -= min(10, len(unsupported_fields) * 2)
    score = max(0, min(100, score))
    status = "good" if score >= 80 else ("warning" if score >= 60 else "poor")

    warnings: list[str] = []
    if missing_customer:
        warnings.append(
            f"Customer ID is missing on {round(missing_customer / max(1, row_count) * 100)}% of bills; customer insights exclude anonymous walk-in bills rather than guessing."
        )
    if invalid_dates:
        warnings.append(f"{invalid_dates:,} rows had unparseable sale dates; all rows were preserved without silent drops.")
    if invalid_cost_price:
        warnings.append(f"{invalid_cost_price:,} rows had missing cost or selling price.")
    if missing_expiry_perishable:
        warnings.append(f"{missing_expiry_perishable:,} perishable rows lacked batch expiry dates.")
    if unsupported_fields:
        warnings.append(
            f"{len(unsupported_fields)} extra column(s) preserved safely in raw import and excluded from numerical KPIs."
        )

    summary = (
        f"Uploaded dataset validated: {row_count:,} bill items preserved with zero silent drops. "
        f"Customer IDs exist on {round((row_count - missing_customer) / max(1, row_count) * 100)}% of bills."
    )
    return checks, warnings, score, status, summary


def build_upload_response(dataset: Dataset) -> dict[str, Any]:
    meta = dataset.customer_meta or {}
    categories = list(meta.get("categories_detected") or [])
    if not categories:
        categories = sorted({row.get("category", "") for row in (dataset.sample_rows or []) if row.get("category")})
    return {
        "dataset_id": dataset.dataset_id,
        "filename": dataset.filename,
        "source_type": dataset.source_type,
        "is_synthetic_demo": dataset.is_synthetic_demo,
        "row_count": dataset.row_count,
        "product_count": dataset.product_count,
        "categories_detected": categories,
        "detected_columns": dataset.detected_columns or [],
        "suggested_mapping": dataset.suggested_mapping or {},
        "unsupported_fields": dataset.unsupported_fields or [],
        "sample_rows": dataset.sample_rows or [],
        "uploaded_at_ist": dataset.uploaded_at_ist,
    }


def build_quality_report_response(dataset: Dataset) -> dict[str, Any]:
    return {
        "dataset_id": dataset.dataset_id,
        "is_synthetic_demo": dataset.is_synthetic_demo,
        "overall_score": dataset.quality_score,
        "status": dataset.quality_status,
        "summary_message": dataset.summary_message,
        "row_count": dataset.row_count,
        "preserved_records_count": dataset.row_count,
        "product_count": dataset.product_count,
        "date_range": {
            "start_date": dataset.date_start or "",
            "end_date": dataset.date_end or "",
        },
        "checks": dataset.checks or [],
        "unsupported_fields": dataset.unsupported_fields or [],
        "warnings": dataset.warnings or [],
    }


def create_uploaded_dataset(
    db: Session,
    filename: str,
    content: bytes,
) -> Dataset:
    headers, rows, source_type = parse_uploaded_file(filename, content)
    mapping = suggest_mapping(headers)
    unsupported = detect_unsupported_fields(headers, mapping)
    checks, warnings, score, status, summary = compute_quality_checks(rows, headers, mapping, unsupported)

    dataset_id = f"ds_{source_type}_{int(datetime.now().timestamp() * 1000)}"
    dataset = Dataset(
        dataset_id=dataset_id,
        filename=filename,
        source_type=source_type,
        is_synthetic_demo=False,
        row_count=len(rows),
        product_count=0,
        quality_score=score,
        quality_status=status,
        uploaded_at_ist=now_ist_iso(),
        detected_columns=headers,
        suggested_mapping=mapping,
        unsupported_fields=unsupported,
        sample_rows=rows[:3],
        raw_rows=json.dumps(rows, ensure_ascii=False),
        checks=checks,
        warnings=warnings,
        summary_message=summary,
        customer_meta={},
    )
    db.add(dataset)
    db.flush()
    normalize_rows_to_tables(db, dataset, mapping, rows)
    # Store detected categories on dataset via customer_meta extension key.
    categories = sorted({p.category for p in db.query(Product).filter(Product.dataset_id == dataset_id).all()})
    meta = dict(dataset.customer_meta or {})
    meta["categories_detected"] = categories
    dataset.customer_meta = meta
    db.commit()
    db.refresh(dataset)
    return dataset


def apply_column_mapping(db: Session, dataset: Dataset, mappings: dict[str, str]) -> Dataset:
    dataset.suggested_mapping = mappings
    if dataset.is_synthetic_demo:
        dataset.quality_score = max(dataset.quality_score, 91)
        dataset.quality_status = "good"
        db.commit()
        db.refresh(dataset)
        return dataset
    rows = json.loads(dataset.raw_rows or "[]")
    headers = dataset.detected_columns or []
    unsupported = detect_unsupported_fields(headers, mappings)
    checks, warnings, score, status, summary = compute_quality_checks(rows, headers, mappings, unsupported)
    dataset.unsupported_fields = unsupported
    dataset.checks = checks
    dataset.warnings = warnings
    dataset.quality_score = score
    dataset.quality_status = status
    dataset.summary_message = summary
    normalize_rows_to_tables(db, dataset, mappings, rows)
    categories = sorted({p.category for p in db.query(Product).filter(Product.dataset_id == dataset.dataset_id).all()})
    meta = dict(dataset.customer_meta or {})
    meta["categories_detected"] = categories
    dataset.customer_meta = meta
    db.commit()
    db.refresh(dataset)
    return dataset


def categories_for_dataset(db: Session, dataset: Dataset) -> list[str]:
    meta = dataset.customer_meta or {}
    if meta.get("categories_detected"):
        return list(meta["categories_detected"])
    rows = db.query(Product.category).filter(Product.dataset_id == dataset.dataset_id).distinct().all()
    return sorted({r[0] for r in rows if r[0]})
