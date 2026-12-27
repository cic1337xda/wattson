from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_owned_device, require_admin
from app.api.v1.admin import apply_room_lock_state
from app.core.config import now_myt
from app.core.database import get_db
from app.models.device import DEFAULT_LOAD_CHANNELS, Device, DeviceMember, LoadChannel, get_device_member_ids
from app.models.telemetry import SwitchEvent
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.device import OverloadConfigRequest, PairDeviceRequest, RoomLockRequest, SwitchCommandRequest
from app.services.audit_service import record_audit
from app.services.mqtt_service import is_device_strictly_online, mqtt_service
from app.services.seed_service import seed_30day_usage_for_device
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/devices", tags=["Devices & Relays"])


def serialize_device(dev: Device) -> dict:
    member_ids = get_device_member_ids(dev)
    return {
        "id": dev.id,
        "name": dev.name,
        "mac_address": dev.mac_address,
        "shared_users_count": len(member_ids),
        "is_online": is_device_strictly_online(dev),
        "overload_enabled": dev.overload_enabled,
        "overload_limit_va": dev.overload_limit_va,
        "room1_locked": dev.room1_locked,
        "room1_lock_reason": dev.room1_lock_reason,
        "room2_locked": dev.room2_locked,
        "room2_lock_reason": dev.room2_lock_reason,
        "last_voltage": dev.last_voltage,
        "last_seen_at": dev.last_seen_at.isoformat() if dev.last_seen_at else None,
        "channels": [
            {
                "channel_index": ch.channel_index,
                "code": ch.code,
                "label": ch.label,
                "room_number": ch.room_number,
                "load_type": ch.load_type,
                "relay_number": ch.relay_number,
                "gpio_pin": ch.gpio_pin,
                "is_on": ch.is_on,
                "last_current_a": ch.last_current_a,
                "last_power_va": ch.last_power_va,
                "today_kwh": ch.today_kwh,
            }
            for ch in dev.channels
        ],
    }


def is_room_locked(device: Device, room_number: int) -> tuple[bool, str | None]:
    if room_number == 1 and device.room1_locked:
        return True, device.room1_lock_reason
    if room_number == 2 and device.room2_locked:
        return True, device.room2_lock_reason
    return False, None


def _broadcast_device_channels(device: Device) -> None:
    ws_loads = [
        {
            "id": ch.channel_index,
            "relay": ch.is_on,
            "current": ch.last_current_a,
            "power": ch.last_power_va,
            "kwh": ch.today_kwh,
        }
        for ch in device.channels
    ]
    ws_manager.broadcast_to_users(
        get_device_member_ids(device),
        {
            "type": "telemetry",
            "device_id": device.id,
            "mac": device.mac_address,
            "voltage": device.last_voltage,
            "total_current": round(sum(c.last_current_a for c in device.channels if c.is_on), 3),
            "total_power": round(sum(c.last_power_va for c in device.channels if c.is_on), 1),
            "loads": ws_loads,
            "timestamp": now_myt().isoformat(),
        },
    )


@router.get("", response_model=ApiResponse)
def list_devices(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    member_dev_ids = [
        row[0]
        for row in db.query(DeviceMember.device_id).filter(DeviceMember.user_id == current_user.id).all()
    ]
    devices = (
        db.query(Device)
        .filter(or_(Device.owner_id == current_user.id, Device.id.in_(member_dev_ids)))
        .order_by(Device.created_at.asc())
        .all()
    )
    return ApiResponse(success=True, message="Devices retrieved", data=[serialize_device(d) for d in devices])


@router.post("", response_model=ApiResponse, status_code=status.HTTP_201_CREATED)
def pair_device(
    body: PairDeviceRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mac = body.mac_address.strip().upper()
    existing = db.query(Device).filter(Device.mac_address == mac).first()
    if existing:
        already_member = (
            existing.owner_id == current_user.id
            or db.query(DeviceMember)
            .filter(DeviceMember.device_id == existing.id, DeviceMember.user_id == current_user.id)
            .first()
            is not None
        )
        if already_member:
            return ApiResponse(success=True, message="ESP32 controller already linked to your account", data=serialize_device(existing))

        # Allow multiple accounts (e.g. roommates sharing a room/office) to link the same ESP32 MAC
        db.add(DeviceMember(device_id=existing.id, user_id=current_user.id, role="member"))
        record_audit(
            db,
            user=current_user,
            action="PAIR_DEVICE",
            target=f"{existing.name} ({existing.mac_address})",
            details="Joined shared ESP32 controller",
            request=request,
            commit=False,
        )
        db.commit()
        db.refresh(existing)
        return ApiResponse(success=True, message="Linked to shared ESP32 controller!", data=serialize_device(existing))

    device = Device(owner_id=current_user.id, name=body.name.strip(), mac_address=mac)
    db.add(device)
    db.flush()
    db.add(DeviceMember(device_id=device.id, user_id=current_user.id, role="owner"))

    for spec in DEFAULT_LOAD_CHANNELS:
        db.add(LoadChannel(device_id=device.id, **spec))

    db.commit()
    db.refresh(device)

    # Auto-seed 30 days of realistic presentation telemetry for newly paired device
    seed_30day_usage_for_device(db, device, force=False)
    record_audit(
        db,
        user=current_user,
        action="PAIR_DEVICE",
        target=f"{device.name} ({device.mac_address})",
        details="Paired ESP32 controller & initialized 30-day usage history",
        request=request,
    )
    return ApiResponse(success=True, message="ESP32 controller paired", data=serialize_device(device))


@router.post("/{device_id}/loads/{channel_index}/switch", response_model=ApiResponse)
def switch_single_load(
    channel_index: int,
    body: SwitchCommandRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    ch = (
        db.query(LoadChannel)
        .filter(LoadChannel.device_id == device.id, LoadChannel.channel_index == channel_index)
        .first()
    )
    if not ch:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Load channel not found.")

    # Enforce Admin Room Lock (blocks turning ON any circuit in a locked room!)
    locked, reason = is_room_locked(device, ch.room_number)
    if locked and body.state:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Room {ch.room_number} is locked by Admin ({reason or 'Penalty cutoff'}). Contact an administrator to unlock.",
        )

    ch.is_on = body.state
    if not body.state:
        ch.last_current_a = 0.0
        ch.last_power_va = 0.0

    sent = mqtt_service.publish_command(device.mac_address, {"cmd": "set", "ch": channel_index, "state": 1 if body.state else 0})
    db.add(SwitchEvent(
        device_id=device.id,
        channel_index=channel_index,
        circuit_name=ch.label,
        action="TURN ON" if body.state else "TURN OFF",
        voltage_v=device.last_voltage,
        current_a=ch.last_current_a,
        power_va=ch.last_power_va,
        source="Web UI",
        created_at=now_myt(),
    ))
    record_audit(
        db,
        user=current_user,
        action="SWITCH_LOAD",
        target=f"{device.name} · {ch.label}",
        details=f"Switched {'ON' if body.state else 'OFF'}",
        request=request,
        commit=False,
    )
    db.commit()
    _broadcast_device_channels(device)

    return ApiResponse(
        success=True,
        message=f"{ch.code} switched {'ON' if body.state else 'OFF'}",
        data={"channel_index": channel_index, "state": body.state, "mqtt_dispatched": sent},
    )


@router.post("/{device_id}/switch-all", response_model=ApiResponse)
def switch_all_loads(
    body: SwitchCommandRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    if body.state and device.room1_locked and device.room2_locked:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Both rooms are currently locked by Admin.",
        )

    skipped_locked = []
    sent_any = False
    for ch in device.channels:
        locked, _ = is_room_locked(device, ch.room_number)
        if body.state and locked:
            if ch.room_number not in skipped_locked:
                skipped_locked.append(ch.room_number)
            continue
        ch.is_on = body.state
        if not body.state:
            ch.last_current_a = 0.0
            ch.last_power_va = 0.0
        if skipped_locked:
            if mqtt_service.publish_command(device.mac_address, {"cmd": "set", "ch": ch.channel_index, "state": 1 if body.state else 0}):
                sent_any = True

    if not skipped_locked:
        sent_any = mqtt_service.publish_command(device.mac_address, {"cmd": "all", "state": 1 if body.state else 0})

    db.add(SwitchEvent(
        device_id=device.id,
        channel_index=None,
        circuit_name="All Circuits",
        action="ALL ON" if body.state else "ALL OFF",
        voltage_v=device.last_voltage,
        source="Master Switch",
        created_at=now_myt(),
    ))
    record_audit(
        db,
        user=current_user,
        action="SWITCH_ALL",
        target=f"{device.name} ({device.mac_address})",
        details=f"Master {'ON' if body.state else 'OFF'}" + (f" (skipped locked Room {skipped_locked})" if skipped_locked else ""),
        request=request,
        commit=False,
    )
    db.commit()
    _broadcast_device_channels(device)
    return ApiResponse(
        success=True,
        message=f"Circuits switched {'ON' if body.state else 'OFF'}" + (f" (Room {skipped_locked[0]} remains locked by Admin)" if skipped_locked else ""),
        data={"state": body.state, "mqtt_dispatched": sent_any, "skipped_rooms": skipped_locked},
    )


@router.post("/{device_id}/rooms/{room_number}/switch", response_model=ApiResponse)
def switch_room_loads(
    room_number: int,
    body: SwitchCommandRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    """Switch all 3 circuits in Room 1 or Room 2 ON or OFF (respects Admin Room Lock)."""
    if room_number not in (1, 2):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Room number must be 1 or 2.")

    locked, reason = is_room_locked(device, room_number)
    if locked and body.state:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Room {room_number} is locked by Admin ({reason or 'Penalty cutoff'}).",
        )

    sent_count = 0
    for ch in device.channels:
        if ch.room_number != room_number:
            continue
        ch.is_on = body.state
        if not body.state:
            ch.last_current_a = 0.0
            ch.last_power_va = 0.0
        if mqtt_service.publish_command(device.mac_address, {"cmd": "set", "ch": ch.channel_index, "state": 1 if body.state else 0}):
            sent_count += 1

    db.add(SwitchEvent(
        device_id=device.id,
        channel_index=None,
        circuit_name=f"Room {room_number} (All Circuits)",
        action=f"ROOM {room_number} ON" if body.state else f"ROOM {room_number} OFF",
        voltage_v=device.last_voltage,
        source="Room Inspector",
        created_at=now_myt(),
    ))
    record_audit(
        db,
        user=current_user,
        action="SWITCH_ROOM",
        target=f"{device.name} · Room {room_number}",
        details=f"Room {room_number} switched {'ON' if body.state else 'OFF'}",
        request=request,
        commit=False,
    )
    db.commit()
    _broadcast_device_channels(device)
    return ApiResponse(
        success=True,
        message=f"Room {room_number} switched {'ON' if body.state else 'OFF'}",
        data={"room_number": room_number, "state": body.state, "mqtt_commands_sent": sent_count},
    )


@router.post("/{device_id}/rooms/{room_number}/lock", response_model=ApiResponse)
def lock_or_unlock_room(
    room_number: int,
    body: RoomLockRequest,
    request: Request,
    admin_user: User = Depends(require_admin),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    """Admin-only power-off & lock penalty for an entire room (Room 1 or Room 2)."""
    result = apply_room_lock_state(db, device, room_number, body.locked, body.reason, admin_user, request)
    return ApiResponse(
        success=True,
        message=f"Room {room_number} {'powered off and locked' if body.locked else 'unlocked'} by Admin.",
        data=result,
    )


@router.patch("/{device_id}/overload", response_model=ApiResponse)
def update_overload_settings(
    body: OverloadConfigRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    device.overload_enabled = body.overload_enabled
    device.overload_limit_va = body.overload_limit_va
    record_audit(
        db,
        user=current_user,
        action="UPDATE_OVERLOAD",
        target=f"{device.name} ({device.mac_address})",
        details=f"Enabled={body.overload_enabled}, Limit={body.overload_limit_va} VA",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(success=True, message="Overload protection updated", data=serialize_device(device))


@router.delete("/{device_id}", response_model=ApiResponse)
def unpair_device(
    request: Request,
    current_user: User = Depends(get_current_user),
    device: Device = Depends(get_owned_device),
    db: Session = Depends(get_db),
):
    mac = device.mac_address
    name = device.name

    # Remove only this user's membership so roommates sharing the same ESP32 keep access
    db.query(DeviceMember).filter(
        DeviceMember.device_id == device.id,
        DeviceMember.user_id == current_user.id,
    ).delete()
    db.flush()

    remaining_members = (
        db.query(DeviceMember)
        .filter(DeviceMember.device_id == device.id)
        .order_by(DeviceMember.created_at.asc())
        .all()
    )

    if device.owner_id == current_user.id:
        if remaining_members:
            # Transfer primary ownership cleanly to the next shared member
            next_owner = remaining_members[0]
            device.owner_id = next_owner.user_id
            next_owner.role = "owner"
        else:
            db.delete(device)
    elif not remaining_members and not db.query(User).filter(User.id == device.owner_id).first():
        db.delete(device)

    record_audit(
        db,
        user=current_user,
        action="UNPAIR_DEVICE",
        target=f"{name} ({mac})",
        details="Controller unlinked from account",
        request=request,
        commit=False,
    )
    db.commit()
    return ApiResponse(success=True, message=f"Controller {mac} unlinked from your account", data={"mac_address": mac})
