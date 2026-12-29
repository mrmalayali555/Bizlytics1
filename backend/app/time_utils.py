from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def now_ist() -> datetime:
    return datetime.now(IST)


def now_ist_iso() -> str:
    return now_ist().replace(microsecond=0).isoformat()


def parse_date(value: str | date | datetime | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    # Handle ISO datetime with timezone or plain YYYY-MM-DD
    try:
        cleaned = text.replace("Z", "+00:00")
        if "T" in cleaned or " " in cleaned:
            dt = datetime.fromisoformat(cleaned)
            return dt.date()
        return date.fromisoformat(cleaned[:10])
    except ValueError:
        for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d", "%d %b %Y", "%d-%b-%Y"):
            try:
                return datetime.strptime(text[:11].strip(), fmt).date()
            except ValueError:
                continue
    return None


def parse_datetime_ist(value: str | None) -> datetime | None:
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        cleaned = text.replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=IST)
        return dt.astimezone(IST)
    except ValueError:
        d = parse_date(text)
        if d is None:
            return None
        return datetime(d.year, d.month, d.day, tzinfo=IST)


def format_label(d: date) -> str:
    return f"{d.day} {d.strftime('%b')}"


def weekday_short(d: date) -> str:
    return d.strftime("%a")
