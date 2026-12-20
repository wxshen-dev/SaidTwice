"""Private, versioned student-visible Canvas assessment records."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0046_canvas_records"
down_revision = "0045_canvas_auto"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("canvas_link", sa.Column("record_consent", sa.String(64)))
    op.add_column("canvas_link", sa.Column("record_status", JSONB))
    op.create_table(
        "canvas_record",
        sa.Column(
            "course_id",
            sa.Integer,
            sa.ForeignKey("canvas_link.course_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("student_id", sa.BigInteger, primary_key=True),
        sa.Column("assignment_id", sa.BigInteger, primary_key=True),
        sa.Column("revision", sa.Integer, primary_key=True),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("payload", JSONB, nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade():
    op.drop_table("canvas_record")
    op.drop_column("canvas_link", "record_status")
    op.drop_column("canvas_link", "record_consent")
