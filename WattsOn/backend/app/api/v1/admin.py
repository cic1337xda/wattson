from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import now_myt, settings
from app.core.database import get_db
from app.models.audit import AuditLog
from app.models.device import Device, get_device_member_ids
from app.models.telemetry import SwitchEvent
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.device import AddAdminRequest, AdminRoleRequest, RoomLockRequest
from app.core.security import hash_password, validate_password_strength
from app.services.audit_service import record_audit
from app.services.mqtt_service import is_device_strictly_online, mqtt_service
from app.services.seed_service import seed_30day_usage_for_device
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/admin", tags=["Admin Control Panel"])

ROOM_CHANNEL_INDICES = {
    1: (0, 1, 4),  # R1-Socket1, R1-Socket2, R1-Lamp
    2: (2, 3, 5),  # R2-Socket1, R2-Socket2, R2-Lamp
}


def apply_room_lock_state(
    db: Session,
    device: Device,
    room_number: int,
    locked: bool,
    reason: str,
    admin_user: User,
    request: Request | None = None,
) -> dict:
    if room_number not in ROOM_CHANNEL_INDICES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Room number must be 1 or 2.")

    clean_reason = (reason or "Excessive energy consumption penalty").strip()[:200] if locked else None
    if room_number == 1:
        device.room1_locked = locked
        device.room1_lock_reason = clean_reason
    else:
        device.room2_locked = locked
        device.room2_lock_reason = clean_reason

    mqtt_dispatched = 0
    if locked:
        # Immediately power off all 3 circuits in that room & send MQTT OFF commands
        for ch in device.channels:
            if ch.channel_index in ROOM_CHANNEL_INDICES[room_number]:
                ch.is_on = False
                ch.last_current_a = 0.0
                ch.last_power_va = 0.0
                if mqtt_service.publish_command(device.mac_address, {"cmd": "set", "ch": ch.channel_index, "state": 0}):
                    mqtt_dispatched += 1

    action_label = f"ROOM {room_number} LOCKED" if locked else f"ROOM {room_number} UNLOCKED"
    db.add(SwitchEvent(
        device_id=device.id,
        channel_index=None,
        circuit_name=f"Room {room_number} (All Circuits)",
        action=action_label,
        voltage_v=device.last_voltage,
        current_a=0.0,
        power_va=0.0,
        source=f"Admin ({admin_user.email})",
        created_at=now_myt(),
    ))

    record_audit(
        db,
        user=admin_user,
        action="ROOM_LOCK" if locked else "ROOM_UNLOCK",
        target=f"{device.name} ({device.mac_address}) · Room {room_number}",
        details=clean_reason or "Room access restored by admin",
        request=request,
        commit=False,
    )
    db.commit()
    db.refresh(device)

    # Notify all accounts linked to this ESP32 live via WebSocket
    ws_manager.broadcast_to_users(get_device_member_ids(device), {
        "type": "room_lock",
        "device_id": device.id,
        "room1_locked": device.room1_locked,
        "room1_lock_reason": device.room1_lock_reason,
        "room2_locked": device.room2_locked,
        "room2_lock_reason": device.room2_lock_reason,
    })

    return {
        "device_id": device.id,
        "room_number": room_number,
        "locked": locked,
        "reason": clean_reason,
        "mqtt_commands_sent": mqtt_dispatched,
    }


@router.get("/overview", response_model=ApiResponse)
def admin_overview(admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    total_users = db.query(User).count()
    total_admins = db.query(User).filter(User.is_admin.is_(True)).count()
    total_devices = db.query(Device).count()
    locked_rooms = (
        db.query(Device).filter(Device.room1_locked.is_(True)).count()
        + db.query(Device).filter(Device.room2_locked.is_(True)).count()
    )
    total_audits = db.query(AuditLog).count()
    return ApiResponse(
        success=True,
        message="Admin overview loaded",
        data={
            "total_users": total_users,
            "total_admins": total_admins,
            "total_devices": total_devices,
            "locked_rooms": locked_rooms,
            "total_audit_logs": total_audits,
            "super_admin_email": settings.SUPER_ADMIN_EMAIL.lower(),
        },
    )


@router.get("/users", response_model=ApiResponse)
def list_all_users(admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.created_at.desc()).all()
    super_email = settings.SUPER_ADMIN_EMAIL.strip().lower()
    data = []
    for u in users:
        linked_map = {d.id: d for d in u.devices}
        for m in u.device_memberships:
            if m.device:
                linked_map[m.device.id] = m.device
        linked_list = list(linked_map.values())
        data.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "is_verified": u.is_verified,
                "is_admin": u.is_admin,
                "is_super_admin": u.email.lower() == super_email,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "created_at": u.created_at.isoformat(),
                "device_count": len(linked_list),
                "devices": [
                    {
                        "id": d.id,
                        "name": d.name,
                        "mac_address": d.mac_address,
                        "is_online": is_device_strictly_online(d),
                        "room1_locked": d.room1_locked,
                        "room1_lock_reason": d.room1_lock_reason,
                        "room2_locked": d.room2_locked,
                        "room2_lock_reason": d.room2_lock_reason,
                    }
                    for d in linked_list
                ],
            }
        )
    return ApiResponse(success=True, message="Users loaded", data=data)


@router.post("/users/add-admin", response_model=ApiResponse)
def add_or_promote_admin(
    body: AddAdminRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Promote an existing user by email, or create a new verified Admin account directly."""
    email = body.email.strip().lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        existing.is_admin = True
        existing.is_verified = True
        record_audit(
            db,
            user=admin_user,
            action="PROMOTE_ADMIN",
            target=existing.email,
            details=f"Promoted existing user {existing.full_name} to Admin",
            request=request,
            commit=False,
        )
        db.commit()
        return ApiResponse(
            success=True,
            message=f"{existing.email} promoted to Admin!",
            data={"id": existing.id, "email": existing.email, "is_admin": True, "created": False},
        )

    if not body.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User not registered yet. Provide a temporary password to create this Admin account directly.",
        )
    pwd_err = validate_password_strength(body.password)
    if pwd_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=pwd_err)

    new_admin = User(
        full_name=body.full_name.strip() or "WattsOn Admin",
        email=email,
        hashed_password=hash_password(body.password),
        is_verified=True,
        is_admin=True,
    )
    db.add(new_admin)
    db.flush()
    record_audit(
        db,
        user=admin_user,
        action="PROMOTE_ADMIN",
        target=new_admin.email,
        details=f"Created new Admin account for {new_admin.full_name}",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(
        success=True,
        message=f"New Admin account created for {new_admin.email}!",
        data={"id": new_admin.id, "email": new_admin.email, "is_admin": True, "created": True},
    )


@router.post("/users/{user_id}/role", response_model=ApiResponse)
def update_user_admin_role(
    user_id: int,
    body: AdminRoleRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    super_email = settings.SUPER_ADMIN_EMAIL.strip().lower()
    if target.email.lower() == super_email and not body.is_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The primary super-admin account cannot be demoted.",
        )

    target.is_admin = body.is_admin
    record_audit(
        db,
        user=admin_user,
        action="PROMOTE_ADMIN" if body.is_admin else "DEMOTE_ADMIN",
        target=target.email,
        details=f"Set is_admin={body.is_admin} for {target.full_name}",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(
        success=True,
        message=f"{target.email} is now {'an Admin' if body.is_admin else 'a Standard User'}.",
        data={"id": target.id, "email": target.email, "is_admin": target.is_admin},
    )


@router.get("/devices", response_model=ApiResponse)
def list_all_devices_for_admin(admin_user: User = Depends(require_admin), db: Session = Depends(get_db)):
    devices = db.query(Device).order_by(Device.created_at.desc()).all()
    data = [
        {
            "id": d.id,
            "name": d.name,
            "mac_address": d.mac_address,
            "owner_email": d.owner.email if d.owner else "-",
            "owner_name": d.owner.full_name if d.owner else "-",
            "shared_users_count": len(get_device_member_ids(d)),
            "is_online": is_device_strictly_online(d),
            "last_voltage": d.last_voltage,
            "room1_locked": d.room1_locked,
            "room1_lock_reason": d.room1_lock_reason,
            "room2_locked": d.room2_locked,
            "room2_lock_reason": d.room2_lock_reason,
            "daily_records_count": len(d.daily_usages),
        }
        for d in devices
    ]
    return ApiResponse(success=True, message="All devices loaded", data=data)


@router.post("/devices/{device_id}/rooms/{room_number}/lock", response_model=ApiResponse)
def admin_lock_room(
    device_id: int,
    room_number: int,
    body: RoomLockRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    device = db.query(Device).filter(Device.id == device_id).first()
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    result = apply_room_lock_state(db, device, room_number, body.locked, body.reason, admin_user, request)
    return ApiResponse(
        success=True,
        message=f"Room {room_number} {'powered off and locked' if body.locked else 'unlocked'}.",
        data=result,
    )


@router.post("/devices/{device_id}/seed-30days", response_model=ApiResponse)
def admin_seed_30day_data(
    device_id: int,
    request: Request,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    device = db.query(Device).filter(Device.id == device_id).first()
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    days_created = seed_30day_usage_for_device(db, device, force=True)
    record_audit(
        db,
        user=admin_user,
        action="SEED_30DAY_DATA",
        target=f"{device.name} ({device.mac_address})",
        details=f"Generated {days_created} days of realistic monthly room & socket usage",
        request=request,
    )
    return ApiResponse(
        success=True,
        message=f"Generated {days_created} days of realistic energy data for {device.name}.",
        data={"device_id": device.id, "days_seeded": days_created},
    )


@router.get("/audit-logs", response_model=ApiResponse)
def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    action: str | None = Query(default=None),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog)
    if action and action != "ALL":
        query = query.filter(AuditLog.action == action)
    rows = query.order_by(AuditLog.created_at.desc()).limit(limit).all()
    data = [
        {
            "id": r.id,
            "user_email": r.user_email,
            "user_name": r.user_name,
            "action": r.action,
            "target": r.target,
            "details": r.details,
            "ip_address": r.ip_address,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
    return ApiResponse(success=True, message="Audit logs loaded", data=data)
