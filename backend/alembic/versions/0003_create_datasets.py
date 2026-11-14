"""Add project-scoped dataset summaries.

Revision ID: 0003_create_datasets
Revises: 0002_create_project_files
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0003_create_datasets'
down_revision = '0002_create_project_files'
branch_labels = None
depends_on = None

def upgrade() -> None:
    op.create_table(
        'datasets',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('project_id', sa.Uuid(as_uuid=True), sa.ForeignKey('projects.id'), nullable=False),
        sa.Column('file_id', sa.Uuid(as_uuid=True), sa.ForeignKey('project_files.id'), nullable=False),
        sa.Column('sheet_index', sa.Integer(), nullable=False),
        sa.Column('sheet_name', sa.String(255)),
        sa.Column('row_count', sa.Integer(), nullable=False),
        sa.Column('column_count', sa.Integer(), nullable=False),
        sa.Column('null_count', sa.Integer(), nullable=False),
        sa.Column('duplicate_row_count', sa.Integer(), nullable=False),
        sa.Column('columns', JSONB(), nullable=False),
        sa.Column('observations', JSONB(), nullable=False),
        sa.Column('concerns', JSONB(), nullable=False),
        sa.Column('processed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('outcome', sa.String(20), nullable=False),
        sa.UniqueConstraint('file_id', 'sheet_index', name='uq_datasets_file_sheet'),
    )
    op.create_index('ix_datasets_project_file', 'datasets', ['project_id', 'file_id'])

def downgrade() -> None:
    op.drop_index('ix_datasets_project_file', table_name='datasets')
    op.drop_table('datasets')
