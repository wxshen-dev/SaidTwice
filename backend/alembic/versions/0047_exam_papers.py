"""New original exam papers. Retain existing question-bank snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0047_exam_papers"
down_revision = "0046_canvas_records"
branch_labels = None
depends_on = None


def assessment():
    return sa.Column(
        "assessment_id",
        sa.Integer,
        sa.ForeignKey("assessment_event.id", ondelete="CASCADE"),
        nullable=False,
    )


def upgrade():
    op.create_table(
        "paper_call",
        sa.Column("ticket", sa.Uuid, primary_key=True),
        assessment(),
        sa.Column("purpose", sa.String(12), nullable=False),
        sa.Column(
            "started",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("finished", sa.DateTime(timezone=True)),
        sa.Column("usage", JSONB),
        sa.CheckConstraint("purpose in ('generate','grade','retest')"),
    )
    op.create_index(
        "uq_paper_busy",
        "paper_call",
        ["assessment_id"],
        unique=True,
        postgresql_where=sa.text("finished IS NULL"),
    )
    op.create_table(
        "exam_paper",
        sa.Column("id", sa.Integer, primary_key=True),
        assessment(),
        sa.Column("ticket", sa.Uuid, nullable=False, unique=True),
        sa.Column(
            "created",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("example", sa.Boolean, nullable=False),
        sa.Column("gap_id", sa.Integer),
        *(
            sa.Column(k, sa.Integer, nullable=False)
            for k in ("version", "minutes", "remaining_ms", "total", "count")
        ),
        sa.Column("deadline", sa.DateTime(timezone=True)),
        sa.Column("score", sa.Integer),
        *(sa.Column(k, JSONB, nullable=False) for k in ("draft", "body", "evidence")),
        sa.Column("report", JSONB),
        sa.CheckConstraint(
            "state in ('ready','running','paused','submitted','graded')"
        ),
        sa.CheckConstraint("remaining_ms >= 0 AND total > 0 AND version >= 0"),
        sa.CheckConstraint("(state = 'running') = (deadline IS NOT NULL)"),
        sa.CheckConstraint("(state = 'graded') = (score IS NOT NULL)"),
        sa.CheckConstraint("score >= 0 AND score <= total"),
    )
    op.create_index("ix_paper_history", "exam_paper", ["assessment_id", "id"])
    op.create_table(
        "exam_gap",
        sa.Column("id", sa.Integer, primary_key=True),
        assessment(),
        sa.Column(
            "run_id",
            sa.Integer,
            sa.ForeignKey("exam_paper.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("part", sa.String(12), nullable=False),
        sa.Column("title", JSONB, nullable=False),
        sa.Column("score", sa.Integer, nullable=False),
        sa.Column("total", sa.Integer, nullable=False),
        sa.Column(
            "resolved_by",
            sa.Integer,
            sa.ForeignKey("exam_paper.id", ondelete="SET NULL"),
        ),
        sa.UniqueConstraint("run_id", "part"),
    )
    op.create_index(
        "ix_gap_open",
        "exam_gap",
        ["assessment_id", "id"],
        postgresql_where=sa.text("resolved_by IS NULL"),
    )
    op.create_foreign_key(
        "fk_paper_gap",
        "exam_paper",
        "exam_gap",
        ["gap_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade():
    op.drop_constraint("fk_paper_gap", "exam_paper", type_="foreignkey")
    op.drop_table("exam_gap")
    op.drop_table("exam_paper")
    op.drop_table("paper_call")
