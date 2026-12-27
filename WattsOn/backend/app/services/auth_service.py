from datetime import timedelta
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import now_myt
from app.core.security import (
    generate_otp_code,
    hash_otp,
    hash_password,
    validate_password_strength,
    verify_otp_hash,
    verify_password,
)
from app.models.otp import OTPCode
from app.models.user import User
from app.services.email_service import send_otp_email

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15
OTP_EXPIRE_MINUTES = 10


def issue_otp(db: Session, user: User, purpose: str) -> str:
    # Invalidate older unused OTPs for the same purpose
    db.query(OTPCode).filter(
        OTPCode.user_id == user.id,
        OTPCode.purpose == purpose,
        OTPCode.used.is_(False),
    ).update({"used": True})

    code = generate_otp_code()
    record = OTPCode(
        user_id=user.id,
        purpose=purpose,
        code_hash=hash_otp(code),
        expires_at=now_myt() + timedelta(minutes=OTP_EXPIRE_MINUTES),
        used=False,
    )
    db.add(record)
    db.commit()
    send_otp_email(user.email, user.full_name, code, purpose)
    return code


def register_user(db: Session, full_name: str, email: str, password: str) -> User:
    normalized_email = email.strip().lower()
    err = validate_password_strength(password)
    if err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=full_name.strip(),
        email=normalized_email,
        hashed_password=hash_password(password),
        is_verified=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    issue_otp(db, user, "verify_email")
    return user


def verify_email_otp(db: Session, email: str, code: str) -> User:
    user = db.query(User).filter(User.email == email.strip().lower()).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid email or verification code.")

    otp = (
        db.query(OTPCode)
        .filter(OTPCode.user_id == user.id, OTPCode.purpose == "verify_email", OTPCode.used.is_(False))
        .order_by(OTPCode.id.desc())
        .first()
    )
    if not otp or otp.expires_at < now_myt() or not verify_otp_hash(code.strip(), otp.code_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired OTP code.")

    otp.used = True
    user.is_verified = True
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    user = db.query(User).filter(User.email == email.strip().lower()).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    now = now_myt()
    if user.locked_until and user.locked_until > now:
        mins = max(1, int((user.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Account temporarily locked due to failed logins. Try again in {mins} min.",
        )

    if not verify_password(password, user.hashed_password):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= MAX_FAILED_LOGINS:
            user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
            user.failed_login_attempts = 0
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please verify your email address with the 6-digit OTP before signing in.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()
    db.refresh(user)
    return user


def reset_password_with_otp(db: Session, email: str, code: str, new_password: str) -> None:
    err = validate_password_strength(new_password)
    if err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    user = db.query(User).filter(User.email == email.strip().lower()).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid reset request.")

    otp = (
        db.query(OTPCode)
        .filter(OTPCode.user_id == user.id, OTPCode.purpose == "reset_password", OTPCode.used.is_(False))
        .order_by(OTPCode.id.desc())
        .first()
    )
    if not otp or otp.expires_at < now_myt() or not verify_otp_hash(code.strip(), otp.code_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset code.")

    otp.used = True
    user.hashed_password = hash_password(new_password)
    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()
