import uuid
from fastapi import Request
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import settings

limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])

STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


class SecurityAndTraceMiddleware(BaseHTTPMiddleware):
    """Attaches Request-ID, hardened security headers, and Origin/Referer CSRF check."""

    async def dispatch(self, request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())

        # CSRF protection for state-changing cookie-authenticated API calls
        if request.method in STATE_CHANGING_METHODS and request.url.path.startswith("/api/"):
            origin = request.headers.get("origin")
            referer = request.headers.get("referer")
            allowed = set(settings.cors_origins_list)
            if origin and origin not in allowed:
                return JSONResponse(
                    status_code=403,
                    content={
                        "success": False,
                        "message": "Origin rejected by CSRF policy.",
                        "data": None,
                        "error": "CSRF_ORIGIN_MISMATCH",
                    },
                )
            if not origin and referer:
                if not any(referer.startswith(a) for a in allowed):
                    return JSONResponse(
                        status_code=403,
                        content={
                            "success": False,
                            "message": "Referer rejected by CSRF policy.",
                            "data": None,
                            "error": "CSRF_REFERER_MISMATCH",
                        },
                    )

        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response
