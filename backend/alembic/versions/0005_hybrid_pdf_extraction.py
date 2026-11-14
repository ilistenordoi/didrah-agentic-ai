"""Add method-specific hybrid PDF extraction metadata.

Revision ID: 0005_hybrid_pdf_extraction
Revises: 0004_create_document_extractions
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005_hybrid_pdf_extraction"
down_revision = "0004_create_document_extractions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing 0004 rows are pypdf extractions. Backfill before enforcing method-aware keys.
    op.add_column("document_extractions", sa.Column("method", sa.String(20), nullable=False,
                                                     server_default="standard"))
    op.add_column("document_extractions", sa.Column("quality_status", sa.String(20), nullable=False,
                                                     server_default="unverified"))
    op.add_column("document_extractions", sa.Column("quality_warnings", JSONB(), nullable=False,
                                                     server_default=sa.text("'[]'::jsonb")))
    op.add_column("source_segments", sa.Column("method", sa.String(20), nullable=False,
                                                server_default="standard"))
    op.drop_constraint("uq_document_extractions_file", "document_extractions", type_="unique")
    op.create_unique_constraint("uq_document_extractions_file_method", "document_extractions", ["file_id", "method"])
    op.drop_constraint("uq_source_segments_file_ordinal", "source_segments", type_="unique")
    op.create_unique_constraint("uq_source_segments_file_method_ordinal", "source_segments",
                                ["file_id", "method", "ordinal"])
    op.alter_column("document_extractions", "method", server_default=None)
    op.alter_column("document_extractions", "quality_status", server_default=None)
    op.alter_column("document_extractions", "quality_warnings", server_default=None)
    op.alter_column("source_segments", "method", server_default=None)


def downgrade() -> None:
    op.drop_constraint("uq_source_segments_file_method_ordinal", "source_segments", type_="unique")
    op.create_unique_constraint("uq_source_segments_file_ordinal", "source_segments", ["file_id", "ordinal"])
    op.drop_constraint("uq_document_extractions_file_method", "document_extractions", type_="unique")
    op.create_unique_constraint("uq_document_extractions_file", "document_extractions", ["file_id"])
    op.drop_column("source_segments", "method")
    op.drop_column("document_extractions", "quality_warnings")
    op.drop_column("document_extractions", "quality_status")
    op.drop_column("document_extractions", "method")
