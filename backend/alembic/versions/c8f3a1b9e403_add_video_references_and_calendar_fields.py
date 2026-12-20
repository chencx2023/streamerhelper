"""add_video_references_and_calendar_fields

Revision ID: c8f3a1b9e403
Revises: b4e1c9d2a302
Create Date: 2026-12-20 17:45:00.000000
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "c8f3a1b9e403"
down_revision = "b4e1c9d2a302"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "video_references",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("project_id", sa.String(length=40), nullable=False),
        sa.Column("platform", sa.String(length=40), nullable=False, server_default="B站"),
        sa.Column("url", sa.String(length=600), nullable=False, server_default=""),
        sa.Column("author_name", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("title", sa.String(length=240), nullable=False, server_default=""),
        sa.Column("cover_url", sa.String(length=600), nullable=False, server_default=""),
        sa.Column("duration_sec", sa.Integer(), nullable=True),
        sa.Column("transcript_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("keyframe_grid_path", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("style_analysis_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("is_saved", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_video_references_project_id", "video_references", ["project_id"], unique=False)
    op.create_index("ix_video_references_platform", "video_references", ["platform"], unique=False)
    op.create_index("ix_video_references_is_saved", "video_references", ["is_saved"], unique=False)

    op.add_column("kanban_items", sa.Column("canvas_graph_id", sa.String(length=40), nullable=True))
    op.add_column("kanban_items", sa.Column("cover_color", sa.String(length=40), nullable=False, server_default=""))
    op.create_index("ix_kanban_items_canvas_graph_id", "kanban_items", ["canvas_graph_id"], unique=False)

    op.add_column("metric_snapshots", sa.Column("likes", sa.Integer(), nullable=True))
    op.add_column("metric_snapshots", sa.Column("comments", sa.Integer(), nullable=True))
    op.add_column("metric_snapshots", sa.Column("completion_rate", sa.Float(), nullable=True))
    op.add_column("metric_snapshots", sa.Column("retention_3s_rate", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("metric_snapshots", "retention_3s_rate")
    op.drop_column("metric_snapshots", "completion_rate")
    op.drop_column("metric_snapshots", "comments")
    op.drop_column("metric_snapshots", "likes")

    op.drop_index("ix_kanban_items_canvas_graph_id", table_name="kanban_items")
    op.drop_column("kanban_items", "cover_color")
    op.drop_column("kanban_items", "canvas_graph_id")

    op.drop_index("ix_video_references_is_saved", table_name="video_references")
    op.drop_index("ix_video_references_platform", table_name="video_references")
    op.drop_index("ix_video_references_project_id", table_name="video_references")
    op.drop_table("video_references")
