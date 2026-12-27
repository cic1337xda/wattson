import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.api.v1 import admin, auth, devices, health, schedules, telemetry
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.middleware import SecurityAndTraceMiddleware, limiter
from app.core.security import decode_access_token
from app.services.mqtt_service import mqtt_service
from app.services.scheduler_service import scheduler_service
from app.services.seed_service import ensure_super_admin
from app.services.ws_manager import ws_manager


@asynccontextmanager
async def lifespan(app: FastAPI):
    ws_manager.set_loop(asyncio.get_running_loop())
    db = SessionLocal()
    try:
        ensure_super_admin(db)
    except Exception:
        pass
    finally:
        db.close()
    mqtt_service.start()
    scheduler_service.start()
    yield
    scheduler_service.stop()
    mqtt_service.stop()


app = FastAPI(
    title="WattsOn API",
    version="1.0.0",
    docs_url="/api/docs" if settings.ENV != "production" else None,
    redoc_url=None,
    lifespan=lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Request-ID"],
)
app.add_middleware(SecurityAndTraceMiddleware)


@app.exception_handler(HTTPException)
async def standardized_http_exception(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail if isinstance(exc.detail, str) else "Request error",
            "data": None,
            "error": str(exc.detail),
        },
    )


app.include_router(health.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(devices.router, prefix="/api/v1")
app.include_router(schedules.router, prefix="/api/v1")
app.include_router(telemetry.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")


@app.websocket("/ws/telemetry")
async def websocket_telemetry(ws: WebSocket):
    token = ws.cookies.get(settings.COOKIE_NAME)
    payload = decode_access_token(token) if token else None
    if not payload or not payload.get("sub"):
        await ws.close(code=4401)
        return

    user_id = int(payload["sub"])
    await ws_manager.connect(user_id, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(user_id, ws)
