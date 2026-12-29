from __future__ import annotations

import time
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import DEMO_STORE_ID, JWT_EXPIRES_SECONDS
from .database import get_db
from .models import (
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
from .schemas import (
    ActionRespondRequest,
    AdvisorAskRequest,
    ColumnMappingRequest,
    ConsentRequest,
    LoginRequest,
)
from .security import create_access_token, get_current_user
from .services import advisor as advisor_service
from .services import analytics
from .services.datasets import (
    apply_column_mapping,
    build_quality_report_response,
    build_upload_response,
    create_uploaded_dataset,
)
from .services.seed import ensure_seed, load_demo_dataset
from .time_utils import now_ist_iso

router = APIRouter(prefix="/v1")


def _user_profile(user: User) -> dict[str, Any]:
    return {
        "user_id": user.user_id,
        "name": user.name,
        "phone_or_email": user.phone_or_email,
        "role": user.role,
        "preferred_language": user.preferred_language,
    }


def _dataset_summary(dataset: Dataset | None) -> dict[str, Any] | None:
    if dataset is None:
        return None
    return {
        "dataset_id": dataset.dataset_id,
        "filename": dataset.filename,
        "source_type": dataset.source_type,
        "is_synthetic_demo": dataset.is_synthetic_demo,
        "row_count": dataset.row_count,
        "product_count": dataset.product_count,
        "quality_score": dataset.quality_score,
        "quality_status": dataset.quality_status,
        "uploaded_at_ist": dataset.uploaded_at_ist,
    }


def _consent_status(consent: Consent | None) -> dict[str, Any] | None:
    if consent is None:
        return None
    return {
        "consent_id": consent.consent_id,
        "accepted": consent.accepted,
        "purpose_version": consent.purpose_version,
        "purposes": consent.purposes or [],
        "recorded_at_ist": consent.recorded_at_ist,
    }


def _not_found(message: str) -> HTTPException:
    return HTTPException(status_code=404, detail=message)


# ---------------------------------------------------------------------------
# Auth / profile / consent / deletion
# ---------------------------------------------------------------------------

@router.post("/auth/login")
def login(body: LoginRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    ensure_seed(db)
    identifier = body.phone_or_email.strip()
    user = db.scalar(select(User).where(User.phone_or_email == identifier))
    if user is None:
        # Demo-friendly: any non-empty credentials work, creating a lightweight profile.
        user = User(
            user_id=f"usr_{uuid.uuid4().hex[:10]}",
            name="Store Owner",
            phone_or_email=identifier,
            role="owner",
            preferred_language="en",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    token = create_access_token(user.user_id)
    return {
        "access_token": token,
        "token_type": "Bearer",
        "expires_in_seconds": JWT_EXPIRES_SECONDS,
        "user": _user_profile(user),
    }


@router.get("/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    ensure_seed(db)
    store = db.get(Supermarket, DEMO_STORE_ID)
    consent = db.scalar(
        select(Consent).where(Consent.user_id == user.user_id).order_by(Consent.recorded_at_ist.desc())
    )
    if consent is None:
        consent = db.scalar(select(Consent).order_by(Consent.recorded_at_ist.desc()))
    active = analytics.get_active_dataset(db)
    return {
        "user": _user_profile(user),
        "supermarket": {
            "store_id": store.store_id,
            "store_name": store.store_name,
            "location": store.location,
            "state": store.state,
            "store_size": store.store_size,
            "currency": store.currency,
            "sku_count": store.sku_count,
            "categories": store.categories or [],
        }
        if store
        else {},
        "consent": _consent_status(consent),
        "active_dataset": _dataset_summary(active),
    }


@router.post("/consent")
def record_consent(
    body: ConsentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    existing = db.scalar(
        select(Consent).where(Consent.user_id == user.user_id).order_by(Consent.recorded_at_ist.desc())
    )
    now = now_ist_iso()
    if existing is not None:
        existing.accepted = body.accepted
        existing.purpose_version = body.purpose_version
        existing.purposes = body.purposes
        existing.recorded_at_ist = now
        consent = existing
    else:
        consent = Consent(
            consent_id=f"cns_dpdp_{int(time.time())}",
            user_id=user.user_id,
            accepted=body.accepted,
            purpose_version=body.purpose_version,
            purposes=body.purposes,
            recorded_at_ist=now,
        )
        db.add(consent)
    if body.language:
        user.preferred_language = body.language
    db.commit()
    db.refresh(consent)
    return _consent_status(consent) or {}


@router.delete("/data")
def delete_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    datasets = list(db.scalars(select(Dataset)).all())
    deleted_records = sum(int(d.row_count or 0) for d in datasets)
    for model in (DailyLedger, Product, Batch, Customer, BasketPair, Decision, Dataset):
        db.execute(delete(model))
    store = db.get(Supermarket, DEMO_STORE_ID)
    if store is not None:
        store.active_dataset_id = None
    db.commit()
    return {
        "deletion_id": f"del_{int(time.time())}",
        "status": "deleted",
        "deleted_records_count": deleted_records,
        "deleted_at_ist": now_ist_iso(),
        "dpdp_notice": "All supermarket POS bills, batch inventory, and derived forecasts have been erased under DPDP Act 2023.",
    }


# ---------------------------------------------------------------------------
# Datasets
# ---------------------------------------------------------------------------

@router.post("/datasets/upload", status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ensure_seed(db)
    content_type = (request.headers.get("content-type") or "").lower()
    store = db.get(Supermarket, DEMO_STORE_ID)

    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="No file provided in multipart form.")
        filename = getattr(upload, "filename", None) or "upload.csv"
        content = await upload.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        try:
            dataset = create_uploaded_dataset(db, filename, content)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if store is not None:
            store.active_dataset_id = dataset.dataset_id
            store.sku_count = dataset.product_count
            meta = dataset.customer_meta or {}
            if meta.get("categories_detected"):
                store.categories = meta["categories_detected"]
            db.commit()
        return build_upload_response(dataset)

    # JSON body: {"use_demo": true}
    try:
        payload = await request.json()
    except Exception:  # noqa: BLE001
        payload = {}
    use_demo = bool(payload.get("use_demo")) if isinstance(payload, dict) else False
    if use_demo:
        dataset = load_demo_dataset(db, activate=True)
        if store is not None:
            store.sku_count = dataset.product_count
            meta = dataset.customer_meta or {}
            if meta.get("categories_detected"):
                store.categories = meta["categories_detected"]
            db.commit()
        return build_upload_response(dataset)
    raise HTTPException(status_code=400, detail="Provide a CSV/Excel file or set use_demo=true.")


@router.get("/datasets/{dataset_id}/quality-report")
def get_quality_report(
    dataset_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dataset = analytics.get_dataset(db, dataset_id)
    if dataset is None:
        raise _not_found("Dataset not found")
    return build_quality_report_response(dataset)


@router.post("/datasets/{dataset_id}/column-mapping")
def submit_column_mapping(
    dataset_id: str,
    body: ColumnMappingRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dataset = analytics.get_dataset(db, dataset_id)
    if dataset is None:
        raise _not_found("Dataset not found")
    dataset = apply_column_mapping(db, dataset, body.mappings)
    return {
        "dataset_id": dataset.dataset_id,
        "status": "ready",
        "quality_score": dataset.quality_score,
        "quality_status": dataset.quality_status,
        "mapped_fields_count": len([v for v in body.mappings.values() if v]),
        "updated_at_ist": now_ist_iso(),
    }


# ---------------------------------------------------------------------------
# Analytics endpoints
# ---------------------------------------------------------------------------

@router.get("/overview/summary")
def get_overview_summary(
    period: str = Query("30d", pattern="^(7d|30d|90d|365d)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return analytics.build_overview(db, period)


@router.get("/inventory/overview")
def get_inventory_overview(
    filter: str = Query("all"),
    category: str = Query("all"),
    search: str = Query(""),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=500),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return analytics.build_inventory(db, filter=filter, category=category, search=search, page=page, limit=limit)


@router.get("/forecast/demand")
def get_demand_forecast(
    horizon: str = Query("7d", pattern="^(7d|30d)$"),
    category: str = Query("all"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return analytics.build_demand_forecast(db, horizon=horizon, category=category)


@router.get("/forecast/product/{product_id}")
def get_product_forecast(
    product_id: str,
    horizon: str = Query("7d", pattern="^(7d|30d)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    result = analytics.build_product_forecast(db, product_id, horizon=horizon)
    if result is None:
        raise _not_found("Product not found")
    return result


@router.get("/customers/intelligence")
def get_customer_intelligence(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return analytics.build_customers(db)


@router.get("/profit/intelligence")
def get_profit_intelligence(
    period: str = Query("30d", pattern="^(7d|30d|90d|365d)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return analytics.build_profit(db, period)


# ---------------------------------------------------------------------------
# Advisor
# ---------------------------------------------------------------------------

@router.get("/advisor/providers")
def get_advisor_providers() -> dict[str, Any]:
    return {"providers": advisor_service.list_providers()}


@router.get("/advisor/recommendations")
def get_advisor_recommendations(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advisor_service.build_advisor_recommendations(db)


@router.post("/advisor/ask")
def ask_advisor(
    body: AdvisorAskRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    provider = (
        body.provider
        or request.headers.get("X-AI-Provider")
        or request.headers.get("X-LLM-Provider")
    )
    api_key = (
        body.api_key
        or request.headers.get("X-AI-Api-Key")
        or request.headers.get("X-Gemini-Api-Key")
    )
    model = body.model or request.headers.get("X-AI-Model")
    base_url = body.base_url or request.headers.get("X-AI-Base-Url")
    return advisor_service.ask_advisor(
        db,
        question=body.question,
        language=body.language,
        provider=provider,
        api_key=api_key,
        model=model,
        base_url=base_url,
    )


@router.post("/advisor/actions/{action_id}/respond")
def respond_to_advisor_action(
    action_id: str,
    body: ActionRespondRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return advisor_service.respond_to_action(db, action_id, body.decision, body.note)
