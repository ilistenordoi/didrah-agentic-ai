"""Add project-scoped analysis snapshots; no existing data is rewritten."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
revision = '0007_analysis_runs'
down_revision = '0006_manager_decisions'
branch_labels = None
depends_on = None

def upgrade():
    op.create_table('analysis_runs',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('project_id', sa.Uuid(), sa.ForeignKey('projects.id'), nullable=False),
        sa.Column('domain_id', sa.String(50), nullable=False),
        sa.Column('question', sa.Text(), nullable=False),
        sa.Column('status', sa.String(30), nullable=False),
        sa.Column('current_stage', sa.String(50), nullable=False),
        sa.Column('results', JSONB(), nullable=False),
        sa.Column('error_code', sa.String(80)),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index('ix_analysis_runs_project_id', 'analysis_runs', ['project_id'])

def downgrade():
    op.drop_index('ix_analysis_runs_project_id', table_name='analysis_runs')
    op.drop_table('analysis_runs')
