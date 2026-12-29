from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from ..config import DEMO_DATASET_ID, DEMO_STORE_ID, DEMO_USER_ID, MOCK_DATA_DIR
from ..models import (
    BasketPair,
    Batch,
    Consent,
    Customer,
    DailyLedger,
    Dataset,
    Decision,
    Product,
    Supermarket,
    User,
)


def _load_json(name: str):
    path = Path(MOCK_DATA_DIR) / name
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _derive_product_sales(item: dict) -> dict:
    units = round(float(item.get("avg_daily_demand", 0)) * 30, 1)
    selling = int(item.get("selling_price_inr", 0))
    cost = int(item.get("purchase_cost_inr", 0))
    net_sales = int(round(units * selling))
    cogs = int(round(units * cost))
    return {
        "units_sold": units,
        "net_sales_inr": net_sales,
        "cogs_inr": cogs,
        "gross_profit_inr": net_sales - cogs,
        "discount_given_inr": int(round(net_sales * 0.02)),
        "return_loss_inr": int(round(cogs * 0.01)),
        "margin_change_pct": float(item.get("margin_shift", 0) or 0),
    }


def ensure_seed(db: Session) -> None:
    """Seed the demo user, supermarket, consent and dataset once."""
    if db.get(Supermarket, DEMO_STORE_ID) is not None:
        return

    me = _load_json("me.json")
    consent_data = _load_json("consent.json")
    user_data = me["user"]
    db.add(
        User(
            user_id=user_data["user_id"],
            name=user_data["name"],
            phone_or_email=user_data["phone_or_email"],
            role=user_data["role"],
            preferred_language=user_data["preferred_language"],
        )
    )

    store_data = me["supermarket"]
    db.add(
        Supermarket(
            store_id=store_data["store_id"],
            store_name=store_data["store_name"],
            location=store_data["location"],
            state=store_data["state"],
            store_size=store_data["store_size"],
            currency=store_data["currency"],
            sku_count=store_data["sku_count"],
            categories=store_data["categories"],
            active_dataset_id=DEMO_DATASET_ID,
        )
    )
    db.add(
        Consent(
            consent_id=consent_data["consent_id"],
            user_id=user_data["user_id"],
            accepted=bool(consent_data["accepted"]),
            purpose_version=consent_data["purpose_version"],
            purposes=consent_data["purposes"],
            recorded_at_ist=consent_data["recorded_at_ist"],
        )
    )
    db.commit()
    load_demo_dataset(db, activate=True)


def load_demo_dataset(db: Session, activate: bool = True) -> Dataset:
    """Create (or re-create) the synthetic demo dataset and all analytics rows."""
    existing = db.get(Dataset, DEMO_DATASET_ID)
    if existing is not None:
        if activate:
            store = db.get(Supermarket, DEMO_STORE_ID)
            if store is not None:
                store.active_dataset_id = DEMO_DATASET_ID
                db.commit()
        return existing

    upload = _load_json("datasets-upload.json")
    quality = _load_json("datasets-quality-report.json")
    ledger = _load_json("daily-ledger-90d.json")
    inventory = _load_json("inventory-overview.json")
    customers = _load_json("customers-intelligence.json")
    profit = _load_json("profit-intelligence.json")
    advisor = _load_json("advisor-recommendations.json")

    db.add(
        Dataset(
            dataset_id=DEMO_DATASET_ID,
            filename=upload["filename"],
            source_type="demo",
            is_synthetic_demo=True,
            row_count=int(upload["row_count"]),
            product_count=int(upload["product_count"]),
            quality_score=int(quality["overall_score"]),
            quality_status=quality["status"],
            uploaded_at_ist=upload["uploaded_at_ist"],
            date_start=quality["date_range"]["start_date"],
            date_end=quality["date_range"]["end_date"],
            detected_columns=upload["detected_columns"],
            suggested_mapping=upload["suggested_mapping"],
            unsupported_fields=upload["unsupported_fields"],
            sample_rows=upload["sample_rows"],
            raw_rows="[]",
            checks=quality["checks"],
            warnings=quality["warnings"],
            summary_message=quality["summary_message"],
            customer_meta={
                "customer_data_available": customers["customer_data_available"],
                "customer_coverage_pct": customers["customer_coverage_pct"],
                "summary": customers["summary"],
                "segments": customers["segments"],
                "categories_detected": upload["categories_detected"],
            },
        )
    )

    for row in ledger:
        db.add(
            DailyLedger(
                dataset_id=DEMO_DATASET_ID,
                date=row["date"],
                label=row["label"],
                weekday=row["weekday"],
                net_sales_inr=int(row["net_sales_inr"]),
                cogs_inr=int(row["cogs_inr"]),
                gross_profit_inr=int(row["gross_profit_inr"]),
                discount_inr=int(row.get("discount_inr", 0)),
                returns_inr=int(row.get("returns_inr", 0)),
                bills_count=int(row["bills_count"]),
            )
        )

    profit_by_id: dict[str, dict] = {}
    for key in ("top_profit_products", "declining_margin_products"):
        for p in profit.get(key, []):
            profit_by_id[p["product_id"]] = p
    for p in customers.get("frequent_items", []):
        profit_by_id.setdefault(p["product_id"], p)

    for item in inventory["items"]:
        sales = _derive_product_sales(item)
        known = profit_by_id.get(item["product_id"])
        if known:
            for field in (
                "units_sold",
                "net_sales_inr",
                "cogs_inr",
                "gross_profit_inr",
                "discount_given_inr",
                "return_loss_inr",
                "margin_change_pct",
            ):
                if field in known and known[field] is not None:
                    sales[field] = known[field]
        db.add(
            Product(
                dataset_id=DEMO_DATASET_ID,
                product_id=item["product_id"],
                sku=str(item.get("sku", "")),
                name=item["name"],
                category=item["category"],
                unit=item["unit"],
                current_stock=float(item.get("current_stock", 0)),
                minimum_stock=float(item.get("minimum_stock", 0)),
                stock_in_transit=float(item.get("stock_in_transit", 0)),
                avg_daily_demand=float(item.get("avg_daily_demand", 0)),
                supplier_name=item.get("supplier_name", "Local Supplier"),
                supplier_lead_time_days=int(item.get("supplier_lead_time_days", 2)),
                safety_stock=float(item.get("safety_stock", 0)),
                purchase_cost_inr=int(item.get("purchase_cost_inr", 0)),
                selling_price_inr=int(item.get("selling_price_inr", 0)),
                expiry_tracking=bool(item.get("expiry_tracking", False)),
                nearest_expiry_date=item.get("nearest_expiry_date"),
                days_since_last_sale=int(item.get("days_since_last_sale", 0)),
                margin_shift=float(item.get("margin_shift", 0) or 0),
                **sales,
            )
        )

    for b in inventory.get("expiring_batches", []):
        db.add(
            Batch(
                dataset_id=DEMO_DATASET_ID,
                batch_id=b["batch_id"],
                batch_no=b["batch_no"],
                product_id=b["product_id"],
                product_name=b["product_name"],
                category=b["category"],
                quantity=float(b["quantity"]),
                unit=b["unit"],
                expiry_date=b["expiry_date"],
                stock_value_inr=int(b.get("stock_value_inr", 0)),
            )
        )

    for c in customers.get("high_value_customers", []):
        db.add(
            Customer(
                dataset_id=DEMO_DATASET_ID,
                customer_id=c["customer_id"],
                name=c["name"],
                phone_e164=c["phone_e164"],
                segment=c["segment"],
                visits_90d=int(c["visits_90d"]),
                total_spend_inr=int(c["total_spend_inr"]),
                avg_bill_inr=int(c["avg_bill_inr"]),
                days_since_last_visit=int(c["days_since_last_visit"]),
                favorite_category=c["favorite_category"],
            )
        )

    for pair in customers.get("basket_associations", []):
        db.add(
            BasketPair(
                dataset_id=DEMO_DATASET_ID,
                pair_id=pair["pair_id"],
                item_a=pair["item_a"],
                item_b=pair["item_b"],
                co_occurrence_bills=int(pair["co_occurrence_bills"]),
                support_pct=float(pair["support_pct"]),
                confidence_pct=float(pair["confidence_pct"]),
                lift=float(pair["lift"]),
                merchandising_tip=pair.get("merchandising_tip", ""),
            )
        )

    for d in advisor.get("decision_log", []):
        db.add(
            Decision(
                decision_id=d["decision_id"],
                action_id=d["action_id"],
                title=d["title"],
                decision=d["decision"],
                status=d["status"],
                note=d.get("note"),
                recorded_at_ist=d["recorded_at_ist"],
                expected_impact_inr=d.get("expected_impact_inr"),
            )
        )

    if activate:
        store = db.get(Supermarket, DEMO_STORE_ID)
        if store is not None:
            store.active_dataset_id = DEMO_DATASET_ID
    db.commit()
    db.refresh(db.get(Dataset, DEMO_DATASET_ID))
    return db.get(Dataset, DEMO_DATASET_ID)


def get_active_dataset(db: Session) -> Dataset | None:
    store = db.get(Supermarket, DEMO_STORE_ID)
    if store is None or not store.active_dataset_id:
        return None
    return db.get(Dataset, store.active_dataset_id)
