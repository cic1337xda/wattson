from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_device
from app.core.database import get_db
from app.models.device import Device
from app.models.schedule import Schedule
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.schedule import CreateScheduleRequest, ToggleScheduleRequest
from app.services.audit_service import record_audit

router = APIRouter(prefix="/devices/{device_id}/schedules", tags=["Automated Schedules"])


def serialize_schedule(s: Schedule) -> dict:
    days = [int(d) for d in (s.days_of_week or "").split(",") if d.strip().isdigit()]
    return {
        "id": s.id,
        "device_id": s.device_id,
        "name": s.name,
        "target_type": s.target_type,
        "target_index": s.target_index,
        "action": s.action,
        "time_myt": s.time_myt,
        "days_of_week": sorted(days),
        "enabled": s.enabled,
        "last_triggered_date": s.last_triggered_date,
        "created_at": s.created_at.isoformat(),
    }


@router.get("", response_model=ApiResponse)
def list_schedules(device: Device = Depends(get_owned_device), db: Session = Depends(get_db)):
    rows = db.query(Schedule).filter(Schedule.device_id == device.id).order_by(Schedule.time_myt.asc()).all()
    return ApiResponse(success=True, message="Schedules loaded", data=[serialize_schedule(r) for r in rows])


@router.post("", response_model=ApiResponse, status_code=status.HTTP_201_CREATED)
def create_schedule(
    body: CreateScheduleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    if body.target_type == "channel" and (body.target_index is None or body.target_index not in range(6)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Channel target requires index 0..5.")
    if body.target_type == "room" and body.target_index not in (1, 2):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Room target requires index 1 or 2.")

    clean_days = sorted({d for d in body.days_of_week if 0 <= d <= 6})
    if not clean_days:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one day of the week.")

    sched = Schedule(
        device_id=device.id,
        name=body.name.strip(),
        target_type=body.target_type,
        target_index=None if body.target_type == "all" else body.target_index,
        action=body.action,
        time_myt=body.time_myt,
        days_of_week=",".join(str(d) for d in clean_days),
        enabled=True,
    )
    db.add(sched)
    db.flush()
    record_audit(
        db,
        user=current_user,
        action="CREATE_SCHEDULE",
        target=f"{device.name} · {sched.name}",
        details=f"{sched.time_myt} MYT -> {sched.action} ({sched.target_type}:{sched.target_index})",
        request=request,
        commit=False,
    )
    db.commit()
    db.refresh(sched)
    return ApiResponse(success=True, message="Schedule created", data=serialize_schedule(sched))


@router.patch("/{schedule_id}/toggle", response_model=ApiResponse)
def toggle_schedule(
    schedule_id: int,
    body: ToggleScheduleRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    sched = db.query(Schedule).filter(Schedule.id == schedule_id, Schedule.device_id == device.id).first()
    if not sched:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Schedule not found.")
    sched.enabled = body.enabled
    record_audit(
        db,
        user=current_user,
        action="TOGGLE_SCHEDULE",
        target=f"{device.name} · {sched.name}",
        details=f"Enabled={body.enabled}",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(success=True, message="Schedule updated", data=serialize_schedule(sched))


@router.delete("/{schedule_id}", response_model=ApiResponse)
def delete_schedule(
    schedule_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    sched = db.query(Schedule).filter(Schedule.id == schedule_id, Schedule.device_id == device.id).first()
    if not sched:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Schedule not found.")
    name = sched.name
    db.delete(sched)
    record_audit(
        db,
        user=current_user,
        action="DELETE_SCHEDULE",
        target=f"{device.name} · {name}",
        details="Schedule removed",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(success=True, message=f"Schedule '{name}' deleted", data={"id": schedule_id})
