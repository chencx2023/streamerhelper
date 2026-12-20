"""add_canvas_graphs

Revision ID: 9c2d4e8f1a01
Revises: 41fbc5944125
Create Date: 2026-12-20 16:00:00.000000
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "9c2d4e8f1a01"
down_revision = "41fbc5944125"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "canvas_graphs",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("project_id", sa.String(length=40), nullable=False),
        sa.Column("account_id", sa.String(length=40), nullable=True),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("platform", sa.String(length=40), nullable=False),
        sa.Column("dsh_session_id", sa.String(length=120), nullable=False),
        sa.Column("nodes_json", sa.Text(), nullable=False),
        sa.Column("edges_json", sa.Text(), nullable=False),
        sa.Column("viewport_json", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_canvas_graphs_project_id", "canvas_graphs", ["project_id"], unique=False)
    op.create_index("ix_canvas_graphs_account_id", "canvas_graphs", ["account_id"], unique=False)
    op.create_index("ix_canvas_graphs_dsh_session_id", "canvas_graphs", ["dsh_session_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_canvas_graphs_dsh_session_id", table_name="canvas_graphs")
    op.drop_index("ix_canvas_graphs_account_id", table_name="canvas_graphs")
    op.drop_index("ix_canvas_graphs_project_id", table_name="canvas_graphs")
    op.drop_table("canvas_graphs")
