"""Reusable, source-bound teaching sequences from accepted maps."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0044_class_evidence"
down_revision = "0043_professor_report"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "class_evidence",
        sa.Column(
            "material_id",
            sa.Integer(),
            sa.ForeignKey("material.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("content_sha256", sa.String(64), nullable=False),
        sa.Column("rules", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Uuid(), nullable=False),
        sa.Column("traces", JSONB(), nullable=False),
    )


def downgrade():
    op.drop_table("class_evidence")
