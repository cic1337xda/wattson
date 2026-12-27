from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import now_myt, settings
from app.core.database import get_db
from app.core.middleware import limiter
from app.core.security import clear_session_cookie, create_access_token, decode_access_token, set_session_cookie
from app.models.user import User
from app.schemas.auth import (
    EmailOnlyRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    VerifyOtpRequest,
)
from app.schemas.common import ApiResponse
from app.services.audit_service import record_audit
from app.services.auth_service import (
    authenticate_user,
    issue_otp,
    register_user,
    reset_password_with_otp,
    verify_email_otp,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def serialize_user(user: User) -> dict:
    super_email = settings.SUPER_ADMIN_EMAIL.strip().lower()
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "is_verified": user.is_verified,
        "is_admin": user.is_admin,
        "is_super_admin": user.email.lower() == super_email,
    }


@router.post("/register", response_model=ApiResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
def register(request: Request, body: RegisterRequest, db: Session = Depends(get_db)):
    user = register_user(db, body.full_name, body.email, body.password)
    if user.email.lower() == settings.SUPER_ADMIN_EMAIL.strip().lower():
        user.is_admin = True
        db.commit()
        db.refresh(user)
    record_audit(db, user=user, action="REGISTER", target=user.email, details="New account registered (OTP sent)", request=request)
    return ApiResponse(
        success=True,
        message="Account created. Please verify your email using the 6-digit OTP.",
        data=serialize_user(user),
    )


@router.post("/verify-otp", response_model=ApiResponse)
@limiter.limit("12/minute")
def verify_otp(request: Request, body: VerifyOtpRequest, response: Response, db: Session = Depends(get_db)):
    user = verify_email_otp(db, body.email, body.code)
    if user.email.lower() == settings.SUPER_ADMIN_EMAIL.strip().lower():
        user.is_admin = True
    user.last_login_at = now_myt()
    db.commit()
    db.refresh(user)
    record_audit(db, user=user, action="VERIFY_OTP", target=user.email, details="Email verified & session started", request=request)
    token = create_access_token(str(user.id), {"email": user.email})
    set_session_cookie(response, token)
    return ApiResponse(
        success=True,
        message="Email verified and signed in.",
        data=serialize_user(user),
    )


@router.post("/resend-otp", response_model=ApiResponse)
@limiter.limit("5/minute")
def resend_otp(request: Request, body: EmailOnlyRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if user and not user.is_verified:
        issue_otp(db, user, "verify_email")
    return ApiResponse(success=True, message="If eligible, a new verification OTP has been dispatched.")


@router.post("/login", response_model=ApiResponse)
@limiter.limit("15/minute")
def login(request: Request, body: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = authenticate_user(db, body.email, body.password)
    if user.email.lower() == settings.SUPER_ADMIN_EMAIL.strip().lower() and not user.is_admin:
        user.is_admin = True
    user.last_login_at = now_myt()
    db.commit()
    db.refresh(user)
    record_audit(
        db,
        user=user,
        action="LOGIN",
        target=user.email,
        details=f"Signed in ({'Admin' if user.is_admin else 'Standard User'})",
        request=request,
    )
    token = create_access_token(str(user.id), {"email": user.email})
    set_session_cookie(response, token)
    return ApiResponse(
        success=True,
        message="Signed in successfully.",
        data=serialize_user(user),
    )


@router.post("/logout", response_model=ApiResponse)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(settings.COOKIE_NAME)
    payload = decode_access_token(token) if token else None
    if payload and payload.get("sub"):
        user = db.query(User).filter(User.id == int(payload["sub"])).first()
        if user:
            record_audit(db, user=user, action="LOGOUT", target=user.email, details="Signed out", request=request)
    clear_session_cookie(response)
    return ApiResponse(success=True, message="Signed out.")


@router.get("/me", response_model=ApiResponse)
def me(current_user: User = Depends(get_current_user)):
    return ApiResponse(
        success=True,
        message="Authenticated",
        data=serialize_user(current_user),
    )


@router.post("/forgot-password", response_model=ApiResponse)
@limiter.limit("5/minute")
def forgot_password(request: Request, body: EmailOnlyRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if user:
        issue_otp(db, user, "reset_password")
        record_audit(db, user=user, action="FORGOT_PASSWORD", target=user.email, details="Password reset OTP requested", request=request)
    return ApiResponse(success=True, message="If that email is registered, a 6-digit reset OTP has been sent.")


@router.post("/reset-password", response_model=ApiResponse)
@limiter.limit("8/minute")
def reset_password(request: Request, body: ResetPasswordRequest, db: Session = Depends(get_db)):
    reset_password_with_otp(db, body.email, body.code, body.new_password)
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if user:
        record_audit(db, user=user, action="RESET_PASSWORD", target=user.email, details="Password reset completed", request=request)
    return ApiResponse(success=True, message="Password updated successfully.")
