"""Independent course-level teaching analysis and cited excerpts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0043_professor_report"
down_revision = "0042_professor_insights"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "professor_report",
        sa.Column("ticket", sa.Uuid(), primary_key=True),
        sa.Column(
            "course_id",
            sa.Integer(),
            sa.ForeignKey("course.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("report", JSONB()),
        sa.Column("sources", JSONB()),
    )
    op.create_index(
        "ix_report_course_created", "professor_report", ["course_id", "created_at"]
    )


def downgrade():
    op.drop_table("professor_report")
