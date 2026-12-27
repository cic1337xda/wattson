import logging
import resend

from app.core.config import settings

logger = logging.getLogger("wattson.email")


def send_otp_email(to_email: str, full_name: str, otp_code: str, purpose: str) -> None:
    subject = (
        "WattsOn — Verify Your Email Address"
        if purpose == "verify_email"
        else "WattsOn — Password Reset Code"
    )
    action_label = "verify your WattsOn account" if purpose == "verify_email" else "reset your WattsOn password"

    html = f"""
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px;background:#111113;color:#eeeef0;border-radius:18px;border:1px solid #303136;">
      <h2 style="margin:0 0 8px 0;color:#ffffff;font-size:20px;">WattsOn</h2>
      <p style="margin:0 0 18px 0;color:#b2b3bd;font-size:14px;">Hi {full_name}, use the 6-digit code below to {action_label}. This code expires in 10 minutes.</p>
      <div style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;background:#19191b;border:1px solid #3d63dd;border-radius:12px;color:#93b4ff;">
        {otp_code}
      </div>
      <p style="margin:18px 0 0 0;color:#797b86;font-size:12px;">If you did not request this code, you can safely ignore this email.</p>
    </div>
    """

    if not settings.RESEND_API_KEY or settings.RESEND_API_KEY.startswith("re_your"):
        logger.warning("[DEV EMAIL FALLBACK] To=%s Purpose=%s OTP=%s", to_email, purpose, otp_code)
        return

    try:
        resend.api_key = settings.RESEND_API_KEY
        resend.Emails.send({
            "from": settings.RESEND_FROM_EMAIL,
            "to": [to_email],
            "subject": subject,
            "html": html,
        })
    except Exception as exc:
        logger.exception("Failed sending email via Resend: %s", exc)
