"""Add admin RBAC, room lock penalty fields, audit logs, and 30-day daily energy usage

Revision ID: 0002_admin_room_lock_audit
Revises: 0001_initial_schema
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0002_admin_room_lock_audit"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. User RBAC & last_login_at
    op.add_column("users", sa.Column("is_admin", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))

    # Automatically promote bootstrap super-admin email if already registered
    op.execute("UPDATE users SET is_admin = true WHERE LOWER(email) = 'afqabdly@gmail.com'")

    # 2. Room Lock (Power-Off Penalty) columns on devices
    op.add_column("devices", sa.Column("room1_locked", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("devices", sa.Column("room1_lock_reason", sa.String(200), nullable=True))
    op.add_column("devices", sa.Column("room2_locked", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("devices", sa.Column("room2_lock_reason", sa.String(200), nullable=True))

    # 3. Audit Logs table (tracks every login & user/admin action)
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("user_email", sa.String(255), nullable=False, index=True),
        sa.Column("user_name", sa.String(120), nullable=False),
        sa.Column("action", sa.String(64), nullable=False, index=True),
        sa.Column("target", sa.String(160), nullable=False, server_default="-"),
        sa.Column("details", sa.Text(), nullable=False, server_default=""),
        sa.Column("ip_address", sa.String(64), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )

    # 4. Daily Energy Usage table (stores 30-day per-room & per-socket kWh history)
    op.create_table(
        "daily_energy_usage",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("usage_date", sa.Date(), nullable=False, index=True),
        sa.Column("r1_sock1_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("r1_sock2_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("r1_lamp_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("r2_sock1_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("r2_sock2_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("r2_lamp_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("peak_power_va", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("avg_voltage_v", sa.Float(), nullable=False, server_default="237.5"),
        sa.UniqueConstraint("device_id", "usage_date", name="uq_device_usage_date"),
    )


def downgrade() -> None:
    op.drop_table("daily_energy_usage")
    op.drop_table("audit_logs")
    op.drop_column("devices", "room2_lock_reason")
    op.drop_column("devices", "room2_locked")
    op.drop_column("devices", "room1_lock_reason")
    op.drop_column("devices", "room1_locked")
    op.drop_column("users", "last_login_at")
    op.drop_column("users", "is_admin")
