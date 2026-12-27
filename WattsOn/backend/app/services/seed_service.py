import math
import random
from datetime import timedelta
from sqlalchemy.orm import Session

from app.core.config import now_myt, settings
from app.models.audit import DailyEnergyUsage
from app.models.device import Device
from app.models.telemetry import SwitchEvent
from app.models.user import User


def calculate_tnb_bill_rm(kwh: float) -> float:
    """Malaysia TNB Domestic Tiered Tariff calculation."""
    remaining = max(0.0, float(kwh))
    cost = 0.0
    tiers = [
        (200.0, 0.218),
        (100.0, 0.334),
        (300.0, 0.516),
        (float("inf"), 0.546),
    ]
    for limit, rate in tiers:
        if remaining <= 0:
            break
        units = min(remaining, limit)
        cost += units * rate
        remaining -= units
    return round(cost, 2)


def ensure_super_admin(db: Session) -> None:
    """Guarantees bootstrap super-admin email always retains admin privileges."""
    super_email = settings.SUPER_ADMIN_EMAIL.strip().lower()
    user = db.query(User).filter(User.email == super_email).first()
    if user and not user.is_admin:
        user.is_admin = True
        db.commit()


def seed_30day_usage_for_device(db: Session, device: Device, force: bool = False) -> int:
    """
    Populates 30 realistic days of Malaysian smart-office energy telemetry
    for FYP presentation & analytics.
    - Weekdays: active workspace (Room 1 ~58% heavier load, Room 2 ~42% moderate)
    - Weekends: lower standby/occasional load
    - Lamps remain steady (~0.18-0.30 kWh/day each for 10W LEDs) while Socket 1 & 2 vary
    - Monthly total lands ~225-255 kWh (crossing TNB Tier 1 -> Tier 2: ~RM 54-64)
    """
    existing_count = db.query(DailyEnergyUsage).filter(DailyEnergyUsage.device_id == device.id).count()
    today = now_myt().date()
    rng = random.Random(device.id * 971 + today.toordinal() // 30)

    created = 0
    if existing_count < 25 or force:
        if force:
            db.query(DailyEnergyUsage).filter(DailyEnergyUsage.device_id == device.id).delete()
            db.commit()

        for offset in range(29, -1, -1):
            d = today - timedelta(days=offset)
            exists = (
                db.query(DailyEnergyUsage)
                .filter(DailyEnergyUsage.device_id == device.id, DailyEnergyUsage.usage_date == d)
                .first()
            )
            if exists:
                continue

            is_weekend = d.weekday() >= 5
            wave = 1.0 + 0.14 * math.sin((29 - offset) * 0.45)
            wasteful_spike = 1.38 if (not is_weekend and offset in (2, 7, 14, 21)) else 1.0

            if is_weekend:
                r1_s1 = round(rng.uniform(0.65, 1.25), 3)
                r1_s2 = round(rng.uniform(0.55, 1.15), 3)
                r1_lp = round(rng.uniform(0.08, 0.16), 3)
                r2_s1 = round(rng.uniform(0.45, 0.95), 3)
                r2_s2 = round(rng.uniform(0.35, 0.80), 3)
                r2_lp = round(rng.uniform(0.06, 0.14), 3)
                peak_va = round(rng.uniform(180.0, 340.0), 1)
            else:
                r1_s1 = round(rng.uniform(2.10, 3.15) * wave * wasteful_spike, 3)
                r1_s2 = round(rng.uniform(1.85, 2.95) * wave * wasteful_spike, 3)
                r1_lp = round(rng.uniform(0.20, 0.30), 3)
                r2_s1 = round(rng.uniform(1.45, 2.25) * wave, 3)
                r2_s2 = round(rng.uniform(1.15, 1.95) * wave, 3)
                r2_lp = round(rng.uniform(0.18, 0.28), 3)
                peak_va = round(rng.uniform(420.0, 890.0) * (1.12 if wasteful_spike > 1.0 else 1.0), 1)

            db.add(DailyEnergyUsage(
                device_id=device.id,
                usage_date=d,
                r1_sock1_kwh=r1_s1,
                r1_sock2_kwh=r1_s2,
                r1_lamp_kwh=r1_lp,
                r2_sock1_kwh=r2_s1,
                r2_sock2_kwh=r2_s2,
                r2_lamp_kwh=r2_lp,
                peak_power_va=peak_va,
                avg_voltage_v=round(rng.uniform(236.2, 238.6), 1),
            ))
            created += 1
    else:
        created = existing_count

    # Also seed 30 days of realistic timestamped SwitchEvent logs (~210 rows) so
    # the Telemetry & Switch Activity Log + CSV Export have a full 1-month history!
    ev_count = db.query(SwitchEvent).filter(SwitchEvent.device_id == device.id).count()
    if ev_count < 30 or force:
        if force:
            db.query(SwitchEvent).filter(SwitchEvent.device_id == device.id).delete()
            db.commit()

        now = now_myt()
        ev_rng = random.Random(device.id * 409 + 2026)
        circuit_profiles = [
            (0, "Room 1 · Socket 1",     0.420, "Web UI"),
            (1, "Room 1 · Socket 2",     0.301, "Web UI"),
            (4, "Room 1 · Ceiling Lamp", 0.092, "Schedule"),
            (2, "Room 2 · Socket 1",     0.275, "Web UI"),
            (3, "Room 2 · Socket 2",     0.245, "3D Twin"),
            (5, "Room 2 · Ceiling Lamp", 0.091, "Schedule"),
        ]

        for offset in range(29, -1, -1):
            base_day = (now - timedelta(days=offset)).replace(hour=8, minute=0, second=0, microsecond=0)
            is_weekend = base_day.weekday() >= 5
            daily_slots = [
                (8,  ev_rng.randint(5, 40),  4, True),   # Morning R1 Lamp ON
                (8,  ev_rng.randint(15, 55), 0, True),   # Morning R1 Socket 1 ON
                (9,  ev_rng.randint(5, 45),  5, True),   # R2 Lamp ON
                (9,  ev_rng.randint(20, 55), 1, True),   # R1 Socket 2 ON
                (10, ev_rng.randint(5, 50),  2, True),   # R2 Socket 1 ON
                (13, ev_rng.randint(5, 50),  3, True),   # Afternoon R2 Socket 2 ON
                (17, ev_rng.randint(30, 58), 1, False),  # Evening R1 Socket 2 OFF
                (18, ev_rng.randint(10, 50), 0, False),  # Evening R1 Socket 1 OFF
                (18, ev_rng.randint(25, 58), 4, False),  # Evening R1 Lamp OFF
                (19, ev_rng.randint(5, 45),  5, False),  # Evening R2 Lamp OFF
            ]
            if is_weekend:
                daily_slots = daily_slots[:4]

            for hr, mn, ch_idx, turn_on in daily_slots:
                ev_time = base_day.replace(hour=hr, minute=mn, second=ev_rng.randint(2, 57))
                if ev_time > now:
                    continue
                prof = next(p for p in circuit_profiles if p[0] == ch_idx)
                v = round(ev_rng.uniform(236.2, 238.7), 1)
                cur = round(prof[2] * ev_rng.uniform(0.95, 1.08), 3) if turn_on else 0.0
                pwr = round(cur * v, 1) if turn_on else 0.0
                db.add(SwitchEvent(
                    device_id=device.id,
                    channel_index=ch_idx,
                    circuit_name=prof[1],
                    action="TURN ON" if turn_on else "TURN OFF",
                    voltage_v=v,
                    current_a=cur,
                    power_va=pwr,
                    source=prof[3],
                    created_at=ev_time,
                ))

    db.commit()
    return created
