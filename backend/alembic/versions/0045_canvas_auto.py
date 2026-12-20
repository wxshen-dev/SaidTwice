"""Opt-in Canvas schedules and student-visible revisions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0045_canvas_auto"
down_revision = "0044_class_evidence"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("local_setting", sa.Column("canvas_consent", sa.String(64)))
    op.add_column(
        "canvas_link", sa.Column("sync_policy", sa.String(8), nullable=False, server_default="term")
    )
    op.create_check_constraint("ck_sync_policy", "canvas_link", "sync_policy IN ('term','always','off')")
    op.add_column("canvas_link", sa.Column("failures", sa.Integer, nullable=False, server_default="0"))
    for name in ("starts", "ends"):
        op.add_column("canvas_link", sa.Column(name, sa.Date))
    for name in ("light_at", "daily_at", "full_at", "retry_at", "refreshed_at"):
        op.add_column("canvas_link", sa.Column(name, sa.DateTime(timezone=True)))
    op.create_table(
        "canvas_change",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column(
            "course_id",
            sa.Integer,
            sa.ForeignKey("canvas_link.course_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "resource_id", sa.Integer, sa.ForeignKey("canvas_resource.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("prior_id", sa.Integer, sa.ForeignKey("material.id", ondelete="SET NULL")),
        sa.Column("changes", ARRAY(sa.String(18)), nullable=False),
        sa.Column("title", sa.String(240), nullable=False),
        sa.Column("old_due", sa.DateTime(timezone=True)),
        sa.Column("new_due", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("seen", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("reviewed", sa.Boolean, nullable=False, server_default="false"),
    )
    op.create_index("ix_change_course", "canvas_change", ["course_id", "id"])
    op.create_index("ix_change_unseen", "canvas_change", ["id"], postgresql_where=sa.text("NOT seen"))


def downgrade():
    op.drop_table("canvas_change")
    op.drop_constraint("ck_sync_policy", "canvas_link")
    for name in (
        "starts",
        "ends",
        "sync_policy",
        "failures",
        "light_at",
        "daily_at",
        "full_at",
        "retry_at",
        "refreshed_at",
    ):
        op.drop_column("canvas_link", name)
    op.drop_column("local_setting", "canvas_consent")
