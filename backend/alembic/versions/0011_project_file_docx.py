"""Allow DOCX in project file metadata without rewriting existing records."""

from alembic import op
from sqlalchemy import text

revision = "0011_project_file_docx"
down_revision = "0010_strategic_questions"
branch_labels = None
depends_on = None

old_types = "file_type IN ('xlsx', 'csv', 'pdf', 'txt', 'md')"
new_types = "file_type IN ('xlsx', 'csv', 'pdf', 'docx', 'txt', 'md')"


def upgrade() -> None:
    op.drop_constraint("ck_project_files_type", "project_files", type_="check")
    op.create_check_constraint("ck_project_files_type", "project_files", new_types)


def downgrade() -> None:
    if op.get_bind().execute(text("SELECT 1 FROM project_files WHERE file_type = 'docx' LIMIT 1")).first():
        raise RuntimeError("Cannot downgrade while DOCX files are present")
    op.drop_constraint("ck_project_files_type", "project_files", type_="check")
    op.create_check_constraint("ck_project_files_type", "project_files", old_types)
