"""Add structural readiness snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = '0009_readiness_reports'
down_revision = '0008_shared_foundation'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'readiness_reports',
        sa.Column('source_version_id', sa.Uuid(), sa.ForeignKey('source_versions.id'), primary_key=True),
        sa.Column('file_id', sa.Uuid(), nullable=False),
        sa.Column('project_id', sa.Uuid(), nullable=False),
        sa.Column('report', JSONB(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['file_id', 'project_id'], ['project_files.id', 'project_files.project_id']),
    )


def downgrade():
    op.drop_table('readiness_reports')
