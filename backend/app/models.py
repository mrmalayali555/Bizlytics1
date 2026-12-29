from __future__ import annotations

from sqlalchemy import Boolean, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


class User(Base):
    __tablename__ = "users"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), default="Store Owner")
    phone_or_email: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    role: Mapped[str] = mapped_column(String(32), default="owner")
    preferred_language: Mapped[str] = mapped_column(String(8), default="en")


class Supermarket(Base):
    __tablename__ = "supermarkets"

    store_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    store_name: Mapped[str] = mapped_column(String(200), default="Malabar Fresh Mart")
    location: Mapped[str] = mapped_column(String(200), default="Edappally, Kochi")
    state: Mapped[str] = mapped_column(String(80), default="Kerala")
    store_size: Mapped[str] = mapped_column(String(16), default="medium")
    currency: Mapped[str] = mapped_column(String(8), default="INR")
    sku_count: Mapped[int] = mapped_column(Integer, default=0)
    categories: Mapped[list] = mapped_column(JSON, default=list)
    active_dataset_id: Mapped[str | None] = mapped_column(String(80), nullable=True)


class Consent(Base):
    __tablename__ = "consents"

    consent_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), index=True)
    accepted: Mapped[bool] = mapped_column(Boolean, default=True)
    purpose_version: Mapped[str] = mapped_column(String(32), default="2026.1")
    purposes: Mapped[list] = mapped_column(JSON, default=list)
    recorded_at_ist: Mapped[str] = mapped_column(String(40))


class Dataset(Base):
    __tablename__ = "datasets"

    dataset_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    filename: Mapped[str] = mapped_column(String(260))
    source_type: Mapped[str] = mapped_column(String(16), default="csv")
    is_synthetic_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    product_count: Mapped[int] = mapped_column(Integer, default=0)
    quality_score: Mapped[int] = mapped_column(Integer, default=0)
    quality_status: Mapped[str] = mapped_column(String(16), default="good")
    uploaded_at_ist: Mapped[str] = mapped_column(String(40))
    date_start: Mapped[str | None] = mapped_column(String(16), nullable=True)
    date_end: Mapped[str | None] = mapped_column(String(16), nullable=True)
    detected_columns: Mapped[list] = mapped_column(JSON, default=list)
    suggested_mapping: Mapped[dict] = mapped_column(JSON, default=dict)
    unsupported_fields: Mapped[list] = mapped_column(JSON, default=list)
    sample_rows: Mapped[list] = mapped_column(JSON, default=list)
    raw_rows: Mapped[str] = mapped_column(Text, default="[]")
    checks: Mapped[list] = mapped_column(JSON, default=list)
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    summary_message: Mapped[str] = mapped_column(Text, default="")
    customer_meta: Mapped[dict] = mapped_column(JSON, default=dict)


class DailyLedger(Base):
    __tablename__ = "daily_ledger"
    __table_args__ = (UniqueConstraint("dataset_id", "date", name="uq_ledger_dataset_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(80), index=True)
    date: Mapped[str] = mapped_column(String(16))
    label: Mapped[str] = mapped_column(String(24))
    weekday: Mapped[str] = mapped_column(String(8))
    net_sales_inr: Mapped[int] = mapped_column(Integer, default=0)
    cogs_inr: Mapped[int] = mapped_column(Integer, default=0)
    gross_profit_inr: Mapped[int] = mapped_column(Integer, default=0)
    discount_inr: Mapped[int] = mapped_column(Integer, default=0)
    returns_inr: Mapped[int] = mapped_column(Integer, default=0)
    bills_count: Mapped[int] = mapped_column(Integer, default=0)


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("dataset_id", "product_id", name="uq_product_dataset_product"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(80), index=True)
    product_id: Mapped[str] = mapped_column(String(80))
    sku: Mapped[str] = mapped_column(String(80), default="")
    name: Mapped[str] = mapped_column(String(240), default="")
    category: Mapped[str] = mapped_column(String(120), default="Uncategorized")
    unit: Mapped[str] = mapped_column(String(16), default="piece")
    current_stock: Mapped[float] = mapped_column(Float, default=0)
    minimum_stock: Mapped[float] = mapped_column(Float, default=0)
    stock_in_transit: Mapped[float] = mapped_column(Float, default=0)
    avg_daily_demand: Mapped[float] = mapped_column(Float, default=0)
    supplier_name: Mapped[str] = mapped_column(String(200), default="Local Supplier")
    supplier_lead_time_days: Mapped[int] = mapped_column(Integer, default=2)
    safety_stock: Mapped[float] = mapped_column(Float, default=0)
    purchase_cost_inr: Mapped[int] = mapped_column(Integer, default=0)
    selling_price_inr: Mapped[int] = mapped_column(Integer, default=0)
    expiry_tracking: Mapped[bool] = mapped_column(Boolean, default=False)
    nearest_expiry_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    days_since_last_sale: Mapped[int] = mapped_column(Integer, default=0)
    margin_shift: Mapped[float] = mapped_column(Float, default=0)
    units_sold: Mapped[float] = mapped_column(Float, default=0)
    net_sales_inr: Mapped[int] = mapped_column(Integer, default=0)
    cogs_inr: Mapped[int] = mapped_column(Integer, default=0)
    gross_profit_inr: Mapped[int] = mapped_column(Integer, default=0)
    discount_given_inr: Mapped[int] = mapped_column(Integer, default=0)
    return_loss_inr: Mapped[int] = mapped_column(Integer, default=0)
    margin_change_pct: Mapped[float] = mapped_column(Float, default=0)


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(80), index=True)
    batch_id: Mapped[str] = mapped_column(String(80))
    batch_no: Mapped[str] = mapped_column(String(80), default="")
    product_id: Mapped[str] = mapped_column(String(80))
    product_name: Mapped[str] = mapped_column(String(240), default="")
    category: Mapped[str] = mapped_column(String(120), default="")
    quantity: Mapped[float] = mapped_column(Float, default=0)
    unit: Mapped[str] = mapped_column(String(16), default="piece")
    expiry_date: Mapped[str] = mapped_column(String(16), default="")
    stock_value_inr: Mapped[int] = mapped_column(Integer, default=0)


class Customer(Base):
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(80), index=True)
    customer_id: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(160), default="")
    phone_e164: Mapped[str] = mapped_column(String(40), default="")
    segment: Mapped[str] = mapped_column(String(120), default="")
    visits_90d: Mapped[int] = mapped_column(Integer, default=0)
    total_spend_inr: Mapped[int] = mapped_column(Integer, default=0)
    avg_bill_inr: Mapped[int] = mapped_column(Integer, default=0)
    days_since_last_visit: Mapped[int] = mapped_column(Integer, default=0)
    favorite_category: Mapped[str] = mapped_column(String(120), default="")
    first_visit_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    last_visit_date: Mapped[str | None] = mapped_column(String(16), nullable=True)


class BasketPair(Base):
    __tablename__ = "basket_pairs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(80), index=True)
    pair_id: Mapped[str] = mapped_column(String(80))
    item_a: Mapped[str] = mapped_column(String(240))
    item_b: Mapped[str] = mapped_column(String(240))
    co_occurrence_bills: Mapped[int] = mapped_column(Integer, default=0)
    support_pct: Mapped[float] = mapped_column(Float, default=0)
    confidence_pct: Mapped[float] = mapped_column(Float, default=0)
    lift: Mapped[float] = mapped_column(Float, default=0)
    merchandising_tip: Mapped[str] = mapped_column(Text, default="")


class Decision(Base):
    __tablename__ = "decisions"

    decision_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    action_id: Mapped[str] = mapped_column(String(120), index=True)
    title: Mapped[str] = mapped_column(String(300), default="")
    decision: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_at_ist: Mapped[str] = mapped_column(String(40))
    expected_impact_inr: Mapped[int | None] = mapped_column(Integer, nullable=True)
