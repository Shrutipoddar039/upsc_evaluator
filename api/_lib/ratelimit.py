from datetime import datetime, timedelta, timezone

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .models import RateLimit


def consume(db: Session, ip_address: str, now: datetime | None = None, amount: int = 1) -> bool:
    if amount < 1:
        raise ValueError("amount must be positive")
    now = now or datetime.now(timezone.utc)
    limits = (("10m", timedelta(minutes=10), 10), ("day", timedelta(days=1), 100))
    for period, duration, maximum in limits:
        start = datetime.fromtimestamp(int(now.timestamp() // duration.total_seconds()) * int(duration.total_seconds()), timezone.utc)
        statement = insert(RateLimit).values(
            ip_address=ip_address, period=period, window_start=start, request_count=amount
        ).on_conflict_do_update(
            index_elements=["ip_address", "period", "window_start"],
            set_={"request_count": RateLimit.request_count + amount},
        ).returning(RateLimit.request_count)
        count = db.execute(statement).scalar_one()
        if count > maximum:
            db.rollback()
            return False
    db.execute(delete(RateLimit).where(RateLimit.window_start < now - timedelta(days=2)))
    db.commit()
    return True
