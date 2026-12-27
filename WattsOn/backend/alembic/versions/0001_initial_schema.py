"""Initial WattsOn schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-21
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("full_name", sa.String(120), nullable=False),
        sa.Column("email", sa.String(255), nullable=False, unique=True, index=True),
        sa.Column("hashed_password", sa.String(255), nullable=False),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "otp_codes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("purpose", sa.String(32), nullable=False),
        sa.Column("code_hash", sa.String(255), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "devices",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("mac_address", sa.String(32), nullable=False, unique=True, index=True),
        sa.Column("is_online", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("overload_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("overload_limit_va", sa.Float(), nullable=False, server_default="1000.0"),
        sa.Column("last_voltage", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "load_channels",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("channel_index", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("label", sa.String(80), nullable=False),
        sa.Column("room_number", sa.Integer(), nullable=False),
        sa.Column("load_type", sa.String(16), nullable=False),
        sa.Column("relay_number", sa.Integer(), nullable=False),
        sa.Column("gpio_pin", sa.Integer(), nullable=False),
        sa.Column("is_on", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("last_current_a", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("last_power_va", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("today_kwh", sa.Float(), nullable=False, server_default="0.0"),
        sa.UniqueConstraint("device_id", "channel_index", name="uq_device_channel"),
    )

    op.create_table(
        "telemetry_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("voltage_v", sa.Float(), nullable=False),
        sa.Column("total_current_a", sa.Float(), nullable=False),
        sa.Column("total_power_va", sa.Float(), nullable=False),
        sa.Column("channels_json", sa.Text(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )

    op.create_table(
        "switch_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("channel_index", sa.Integer(), nullable=True),
        sa.Column("circuit_name", sa.String(80), nullable=False),
        sa.Column("action", sa.String(48), nullable=False),
        sa.Column("voltage_v", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("current_a", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("power_va", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("source", sa.String(48), nullable=False, server_default="Web UI"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )


def downgrade() -> None:
    op.drop_table("switch_events")
    op.drop_table("telemetry_logs")
    op.drop_table("load_channels")
    op.drop_table("devices")
    op.drop_table("otp_codes")
    op.drop_table("users")
