"""Add project file metadata.

Revision ID: 0002_create_project_files
Revises: 0001_create_projects
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_create_project_files"
down_revision = "0001_create_projects"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_files",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("project_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("original_filename", sa.String(length=255), nullable=False),
        sa.Column("file_type", sa.String(length=10), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("storage_key", sa.String(length=64), nullable=False),
        sa.Column(
            "uploaded_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.CheckConstraint(
            "file_type IN ('xlsx', 'csv', 'pdf', 'txt', 'md')", name="ck_project_files_type"
        ),
        sa.CheckConstraint(
            "status IN ('uploaded', 'processing', 'processed', 'failed')",
            name="ck_project_files_status",
        ),
        sa.CheckConstraint("size_bytes > 0", name="ck_project_files_size_positive"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key"),
    )
    op.create_index(
        "ix_project_files_project_uploaded",
        "project_files",
        ["project_id", "uploaded_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_project_files_project_uploaded", table_name="project_files")
    op.drop_table("project_files")
