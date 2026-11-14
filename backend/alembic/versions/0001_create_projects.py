"""Create the initial projects table.

Revision ID: 0001_create_projects
Revises:
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_create_projects"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("organization_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("issue_description", sa.Text(), nullable=False),
        sa.Column("strategy_path", sa.String(length=40), nullable=False),
        sa.Column("status", sa.String(length=40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "strategy_path IN ('brand', 'business', 'communications', 'product', 'visual-identity')",
            name="ck_projects_strategy_path",
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'in-progress', 'completed')", name="ck_projects_status"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_projects_organization_created", "projects", ["organization_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_projects_organization_created", table_name="projects")
    op.drop_table("projects")
