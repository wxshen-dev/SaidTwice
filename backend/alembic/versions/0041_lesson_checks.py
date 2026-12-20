"""Local lesson checks, durable progress and course-scoped variants."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0041_lesson_checks"
down_revision = "0040_concept_study_guide"
branch_labels = depends_on = None


def course():
    return sa.Column(
        "course_id",
        sa.Integer(),
        sa.ForeignKey("course.id", ondelete="CASCADE"),
        primary_key=True,
    )


def upgrade():
    op.create_table(
        "lesson_check",
        course(),
        sa.Column("version", sa.String(20), primary_key=True),
        sa.Column("step", sa.Integer(), nullable=False),
        sa.Column("state", JSONB(), nullable=False),
    )
    op.create_table(
        "check_variant",
        course(),
        sa.Column(
            "concept_id",
            sa.Integer(),
            sa.ForeignKey("knowledge_point.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("signature", sa.String(20), primary_key=True),
        sa.Column("question", JSONB(), nullable=False),
    )
    op.create_table(
        "check_batch",
        course(),
        sa.Column("ticket", sa.Uuid(), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("count", sa.Integer(), nullable=True),
    )


def downgrade():
    op.drop_table("check_batch")
    op.drop_table("check_variant")
    op.drop_table("lesson_check")
