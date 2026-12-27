from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import now_myt
from app.core.database import get_db
from app.schemas.common import ApiResponse
from app.services.mqtt_service import mqtt_service

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=ApiResponse)
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database unreachable: {exc}",
        )
    return ApiResponse(
        success=True,
        message="WattsOn backend healthy",
        data={
            "database": "connected",
            "mqtt": "connected" if mqtt_service.connected else "connecting",
            "timezone": "Asia/Kuala_Lumpur",
            "timestamp": now_myt().isoformat(),
        },
    )
