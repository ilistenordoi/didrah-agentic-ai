"""Add project-scoped document extraction provenance.

Revision ID: 0004_create_document_extractions
Revises: 0003_create_datasets
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_create_document_extractions"
down_revision = "0003_create_datasets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "document_extractions",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("project_id", sa.Uuid(as_uuid=True), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("file_id", sa.Uuid(as_uuid=True), sa.ForeignKey("project_files.id"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("error_code", sa.String(40)),
        sa.Column("extracted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("file_id", name="uq_document_extractions_file"),
    )
    op.create_index("ix_document_extractions_project_file", "document_extractions", ["project_id", "file_id"])
    op.create_table(
        "source_segments",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("project_id", sa.Uuid(as_uuid=True), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("file_id", sa.Uuid(as_uuid=True), sa.ForeignKey("project_files.id"), nullable=False),
        sa.Column("extraction_id", sa.Uuid(as_uuid=True), sa.ForeignKey("document_extractions.id"), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("page_number", sa.Integer()),
        sa.Column("start_line", sa.Integer()),
        sa.Column("end_line", sa.Integer()),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("extracted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("file_id", "ordinal", name="uq_source_segments_file_ordinal"),
    )
    op.create_index("ix_source_segments_project_file", "source_segments", ["project_id", "file_id"])


def downgrade() -> None:
    op.drop_index("ix_source_segments_project_file", table_name="source_segments")
    op.drop_table("source_segments")
    op.drop_index("ix_document_extractions_project_file", table_name="document_extractions")
    op.drop_table("document_extractions")
