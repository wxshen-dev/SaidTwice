"""One private snapshot per authorized student review."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0048_student_model"
down_revision = "0047_exam_papers"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "student_report",
        sa.Column("ticket", sa.Uuid, primary_key=True),
        sa.Column(
            "course_id",
            sa.Integer,
            sa.ForeignKey("course.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("result", JSONB),
        sa.Column("sources", JSONB),
    )
    op.create_index("ix_student_latest", "student_report", ["course_id", "created_at"])


def downgrade():
    op.drop_table("student_report")
