"""Add device_members join table for multi-account shared ESP32 controllers.

Revision ID: 0004_shared_device_members
Revises: 0003_schedules
Create Date: 2026-12-27 13:15:00+08:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_shared_device_members"
down_revision = "0003_schedules"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_members",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("device_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("role", sa.String(length=24), nullable=False, server_default="member"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(["device_id"], ["devices.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("device_id", "user_id", name="uq_device_member"),
    )
    op.create_index("ix_device_members_device_id", "device_members", ["device_id"])
    op.create_index("ix_device_members_user_id", "device_members", ["user_id"])

    # Backfill existing paired ESP32 owners into device_members
    op.execute(
        """
        INSERT INTO device_members (device_id, user_id, role, created_at)
        SELECT id, owner_id, 'owner', created_at
        FROM devices
        ON CONFLICT (device_id, user_id) DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_device_members_user_id", table_name="device_members")
    op.drop_index("ix_device_members_device_id", table_name="device_members")
    op.drop_table("device_members")
