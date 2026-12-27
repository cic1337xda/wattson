import json
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_owned_device
from app.core.database import get_db
from app.models.audit import DailyEnergyUsage
from app.models.device import Device
from app.models.telemetry import SwitchEvent, TelemetryLog
from app.schemas.common import ApiResponse
from app.services.seed_service import calculate_tnb_bill_rm, seed_30day_usage_for_device

router = APIRouter(prefix="/devices/{device_id}", tags=["Telemetry & Logs"])


@router.get("/telemetry", response_model=ApiResponse)
def get_telemetry_history(
    limit: int = Query(default=60, ge=1, le=500),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(TelemetryLog)
        .filter(TelemetryLog.device_id == device.id)
        .order_by(TelemetryLog.recorded_at.desc())
        .limit(limit)
        .all()
    )
    items = [
        {
            "id": r.id,
            "voltage_v": r.voltage_v,
            "total_current_a": r.total_current_a,
            "total_power_va": r.total_power_va,
            "loads": json.loads(r.channels_json),
            "recorded_at": r.recorded_at.isoformat(),
        }
        for r in reversed(rows)
    ]
    return ApiResponse(success=True, message="Telemetry history loaded", data=items)


@router.get("/events", response_model=ApiResponse)
def get_switch_events(
    limit: int = Query(default=1000, ge=1, le=2000),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    # Ensure 30-day realistic switch events are populated if device has < 30 records
    seed_30day_usage_for_device(db, device, force=False)

    rows = (
        db.query(SwitchEvent)
        .filter(SwitchEvent.device_id == device.id)
        .order_by(SwitchEvent.created_at.desc())
        .limit(limit)
        .all()
    )
    items = [
        {
            "id": r.id,
            "channel_index": r.channel_index,
            "circuit_name": r.circuit_name,
            "action": r.action,
            "voltage_v": r.voltage_v,
            "current_a": r.current_a,
            "power_va": r.power_va,
            "source": r.source,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
    return ApiResponse(success=True, message="Switch events loaded", data=items)


@router.get("/usage/monthly", response_model=ApiResponse)
def get_monthly_room_usage(
    days: int = Query(default=30, ge=7, le=90),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    """Returns 30-day per-room & per-socket energy breakdown + Malaysia TNB bill."""
    # Auto-seed 30 days of realistic presentation history if not yet present
    seed_30day_usage_for_device(db, device, force=False)

    rows = (
        db.query(DailyEnergyUsage)
        .filter(DailyEnergyUsage.device_id == device.id)
        .order_by(DailyEnergyUsage.usage_date.desc())
        .limit(days)
        .all()
    )
    rows = list(reversed(rows))

    r1_s1 = sum(r.r1_sock1_kwh for r in rows)
    r1_s2 = sum(r.r1_sock2_kwh for r in rows)
    r1_lp = sum(r.r1_lamp_kwh for r in rows)
    r2_s1 = sum(r.r2_sock1_kwh for r in rows)
    r2_s2 = sum(r.r2_sock2_kwh for r in rows)
    r2_lp = sum(r.r2_lamp_kwh for r in rows)

    r1_total = r1_s1 + r1_s2 + r1_lp
    r2_total = r2_s1 + r2_s2 + r2_lp
    grand_total = r1_total + r2_total
    peak_va = max((r.peak_power_va for r in rows), default=0.0)

    daily = [
        {
            "date": r.usage_date.isoformat(),
            "label": r.usage_date.strftime("%d %b"),
            "room1_kwh": round(r.r1_sock1_kwh + r.r1_sock2_kwh + r.r1_lamp_kwh, 3),
            "room2_kwh": round(r.r2_sock1_kwh + r.r2_sock2_kwh + r.r2_lamp_kwh, 3),
            "r1_sock1_kwh": round(r.r1_sock1_kwh, 3),
            "r1_sock2_kwh": round(r.r1_sock2_kwh, 3),
            "r1_lamp_kwh": round(r.r1_lamp_kwh, 3),
            "r2_sock1_kwh": round(r.r2_sock1_kwh, 3),
            "r2_sock2_kwh": round(r.r2_sock2_kwh, 3),
            "r2_lamp_kwh": round(r.r2_lamp_kwh, 3),
            "total_kwh": round(
                r.r1_sock1_kwh + r.r1_sock2_kwh + r.r1_lamp_kwh + r.r2_sock1_kwh + r.r2_sock2_kwh + r.r2_lamp_kwh, 3
            ),
            "peak_power_va": round(r.peak_power_va, 1),
        }
        for r in rows
    ]

    total_bill = calculate_tnb_bill_rm(grand_total)
    r1_share = (r1_total / grand_total) if grand_total > 0 else 0.5
    r2_share = (r2_total / grand_total) if grand_total > 0 else 0.5

    return ApiResponse(
        success=True,
        message="Monthly room usage loaded",
        data={
            "days": len(rows),
            "total_kwh": round(grand_total, 2),
            "total_bill_rm": total_bill,
            "peak_power_va": round(peak_va, 1),
            "room1": {
                "total_kwh": round(r1_total, 2),
                "share_pct": round(r1_share * 100, 1),
                "est_cost_rm": round(total_bill * r1_share, 2),
                "socket1_kwh": round(r1_s1, 2),
                "socket2_kwh": round(r1_s2, 2),
                "lamp_kwh": round(r1_lp, 2),
                "locked": device.room1_locked,
                "lock_reason": device.room1_lock_reason,
            },
            "room2": {
                "total_kwh": round(r2_total, 2),
                "share_pct": round(r2_share * 100, 1),
                "est_cost_rm": round(total_bill * r2_share, 2),
                "socket1_kwh": round(r2_s1, 2),
                "socket2_kwh": round(r2_s2, 2),
                "lamp_kwh": round(r2_lp, 2),
                "locked": device.room2_locked,
                "lock_reason": device.room2_lock_reason,
            },
            "daily": daily,
        },
    )
