"""enrich_raw_signal_fields

Revision ID: b4e1c9d2a302
Revises: 9c2d4e8f1a01
Create Date: 2026-12-20 17:00:00.000000
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "b4e1c9d2a302"
down_revision = "9c2d4e8f1a01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("raw_signal_records", sa.Column("cover_url", sa.String(length=600), nullable=False, server_default=""))
    op.add_column("raw_signal_records", sa.Column("hot_comments_json", sa.Text(), nullable=False, server_default="[]"))
    op.add_column("raw_signal_records", sa.Column("summary_one_liner", sa.Text(), nullable=False, server_default=""))
    op.add_column(
        "raw_signal_records",
        sa.Column("low_follower_hit", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("raw_signal_records", sa.Column("engagement_ratio", sa.Float(), nullable=True))
    op.add_column("raw_signal_records", sa.Column("category_tag", sa.String(length=80), nullable=False, server_default=""))
    op.add_column("raw_signal_records", sa.Column("angles_json", sa.Text(), nullable=False, server_default="[]"))
    op.create_index("ix_raw_signal_records_low_follower_hit", "raw_signal_records", ["low_follower_hit"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_raw_signal_records_low_follower_hit", table_name="raw_signal_records")
    op.drop_column("raw_signal_records", "angles_json")
    op.drop_column("raw_signal_records", "category_tag")
    op.drop_column("raw_signal_records", "engagement_ratio")
    op.drop_column("raw_signal_records", "low_follower_hit")
    op.drop_column("raw_signal_records", "summary_one_liner")
    op.drop_column("raw_signal_records", "hot_comments_json")
    op.drop_column("raw_signal_records", "cover_url")
