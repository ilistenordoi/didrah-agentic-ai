"""Persist manager decisions for Brand Strategy projects.

Revision ID: 0006_manager_decisions
Revises: 0005_hybrid_pdf_extraction
"""
from alembic import op
import sqlalchemy as sa

revision = "0006_manager_decisions"
down_revision = "0005_hybrid_pdf_extraction"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "manager_decisions",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("project_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("selected_alternative", sa.Text(), nullable=True),
        sa.Column("manager_decision", sa.Text(), nullable=True),
        sa.Column("manager_rationale", sa.Text(), nullable=True),
        sa.Column("consultation_question", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "selected_alternative IS NOT NULL OR manager_decision IS NOT NULL",
            name="ck_manager_decisions_choice_required",
        ),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_manager_decisions_project_created",
        "manager_decisions",
        ["project_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_manager_decisions_project_created", table_name="manager_decisions")
    op.drop_table("manager_decisions")
