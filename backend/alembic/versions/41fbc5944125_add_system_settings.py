"""add_system_settings

Revision ID: 41fbc5944125
Revises: 508738b7163a
Create Date: 2026-12-20 02:55:01.905769
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = '41fbc5944125'
down_revision = '508738b7163a'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'system_settings',
        sa.Column('key', sa.String(length=80), nullable=False),
        sa.Column('value', sa.Text(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('key'),
    )


def downgrade() -> None:
    op.drop_table('system_settings')
