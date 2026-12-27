from fastapi import Request
from sqlalchemy.orm import Session

from app.core.config import now_myt
from app.models.audit import AuditLog
from app.models.user import User


def extract_client_ip(request: Request | None) -> str:
    if not request:
        return ""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return ""


def record_audit(
    db: Session,
    *,
    action: str,
    target: str = "-",
    details: str = "",
    user: User | None = None,
    user_email: str | None = None,
    user_name: str | None = None,
    request: Request | None = None,
    commit: bool = True,
) -> AuditLog:
    entry = AuditLog(
        user_id=user.id if user else None,
        user_email=(user.email if user else (user_email or "system")).lower(),
        user_name=(user.full_name if user else (user_name or "System")),
        action=action,
        target=target[:160],
        details=details,
        ip_address=extract_client_ip(request),
        created_at=now_myt(),
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry
