"""Course-specific learning expectations, with separate personal review."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0042_professor_insights"
down_revision = "0041_lesson_checks"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "professor_insight",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "course_id",
            sa.Integer(),
            sa.ForeignKey("course.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "concept_id",
            sa.Integer(),
            sa.ForeignKey("knowledge_point.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("facet", sa.String(24), nullable=False),
        sa.Column("scope", sa.String(24), nullable=False),
        sa.Column("task", sa.Integer(), nullable=False),
        sa.Column("content", JSONB(), nullable=False),
        sa.Column("previous", JSONB()),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("decision", sa.String(16), nullable=False, server_default="open"),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.UniqueConstraint(
            "course_id",
            "concept_id",
            "facet",
            "scope",
            "task",
            name="uq_insight_context",
        ),
    )
    op.create_index(
        "ix_insight_course_updated",
        "professor_insight",
        ["course_id", "updated_at", "id"],
    )


def downgrade():
    op.drop_table("professor_insight")
