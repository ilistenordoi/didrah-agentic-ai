"""Verify revision 0010 against real PostgreSQL with synthetic legacy rows."""

import importlib.util
import logging.config
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.exc import IntegrityError

BASE = '0009_readiness_reports'
HEAD = '0010_strategic_questions'
CURRENT_HEAD = '0011_project_file_docx'
BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def database(monkeypatch):
    url = os.getenv('DIDRAH_TEST_DATABASE_URL')
    if not url:
        pytest.skip('Dedicated PostgreSQL integration URL not supplied')
    parsed = sa.make_url(url)
    if parsed.get_backend_name() != 'postgresql' or not (parsed.database or '').startswith('didrah_phase1b_'):
        pytest.fail('Use a dedicated didrah_phase1b_ PostgreSQL database')
    name = f'didrah_phase1b_question_migration_{uuid4().hex[:12]}'
    admin = sa.create_engine(parsed, isolation_level='AUTOCOMMIT')
    with admin.connect() as connection:
        connection.exec_driver_sql(f'CREATE DATABASE "{name}"')
    target = parsed.set(database=name)
    engine = sa.create_engine(target)
    monkeypatch.setenv('DATABASE_URL', target.render_as_string(hide_password=False))
    from app.core.config import get_settings
    get_settings.cache_clear()
    # Alembic runs in-process here. Preserve pytest's log capture and application loggers.
    monkeypatch.setattr(logging.config, 'fileConfig', lambda *_args, **_kwargs: None)
    cfg = Config(str(BACKEND / 'alembic.ini'))
    cfg.set_main_option('script_location', str(BACKEND / 'alembic'))
    try:
        yield cfg, engine
    finally:
        get_settings.cache_clear()
        engine.dispose()
        admin.dispose()


def identity_snapshot(connection):
    metadata = sa.MetaData()
    metadata.reflect(connection)
    return {
        table.name: set(connection.execute(sa.select(*table.primary_key.columns)))
        for table in metadata.tables.values() if table.name != 'alembic_version'
    }


def test_fresh_upgrade_downgrade_and_upgrade(database):
    cfg, engine = database
    command.upgrade(cfg, 'head')
    assert 'strategic_questions' in sa.inspect(engine).get_table_names()
    command.downgrade(cfg, BASE)
    assert 'strategic_questions' not in sa.inspect(engine).get_table_names()
    command.upgrade(cfg, 'head')
    with engine.connect() as connection:
        assert connection.scalar(sa.text('SELECT version_num FROM alembic_version')) == CURRENT_HEAD


def seed_legacy(connection):
    metadata = sa.MetaData()
    metadata.reflect(connection)
    tables = metadata.tables
    project, other, file, other_file, origin, child, unrelated, version = [uuid4() for _ in range(8)]
    for project_id in (project, other):
        connection.execute(tables['projects'].insert().values(
            id=project_id, title='Fixture', issue_description='Synthetic question', strategy_path='brand', status='draft',
        ))
    for file_id, project_id in ((file, project), (other_file, other)):
        connection.execute(tables['project_files'].insert().values(
            id=file_id, project_id=project_id, original_filename='fixture.csv', file_type='csv',
            size_bytes=10, storage_key=str(file_id), status='uploaded',
        ))
    now = datetime.now(timezone.utc)
    for index, (run_id, status, results) in enumerate((
        (origin, 'awaiting_clarification', {}),
        (child, 'completed', {'continuation': {'originRunId': str(origin)}}),
        (unrelated, 'running', {}),
    )):
        connection.execute(tables['analysis_runs'].insert().values(
            id=run_id, project_id=project, domain_id='brand_strategy', question='Identical question text',
            status=status, current_stage=status, results=results, created_at=now + timedelta(seconds=index),
        ))
    connection.execute(tables['analysis_decisions'].insert().values(
        id=uuid4(), project_id=project, run_id=child, domain_id='brand_strategy', actor_id='fixture',
        content={'managerDecision': 'Synthetic choice'}, approval_state='recorded_by_manager',
    ))
    connection.execute(tables['manager_decisions'].insert().values(
        id=uuid4(), project_id=project, manager_decision='Legacy decision',
    ))
    sha = 'a' * 64
    connection.execute(tables['source_versions'].insert().values(
        id=version, project_id=project, file_id=file, sha256=sha, metadata_snapshot={},
    ))
    reference = {'id': str(version), 'fileId': str(file), 'sha256': sha}
    connection.execute(tables['tool_executions'].insert().values(
        id=uuid4(), project_id=project, run_id=child, tool_id='dataset.calculate',
        fingerprint='fixture', arguments={}, status='succeeded', duration_ms=0,
        result={'sourceVersions': [reference, reference, {**reference, 'sha256': 'b' * 64}]},
    ))
    return project, file, other_file, origin, child, unrelated, version


def test_backfill_preserves_legacy_rows_and_enforces_scope(database):
    cfg, engine = database
    command.upgrade(cfg, BASE)
    with engine.begin() as connection:
        project, file, other_file, origin, child, unrelated, version = seed_legacy(connection)
        before = identity_snapshot(connection)
    command.upgrade(cfg, 'head')
    with engine.begin() as connection:
        snapshot = identity_snapshot(connection)
        assert {name: snapshot[name] for name in before} == before
        questions = dict(connection.execute(sa.text('SELECT id, status FROM strategic_questions')).all())
        assert questions == {origin: 'decided', unrelated: 'active'}
        rows = connection.execute(sa.text('SELECT id, question_id, previous_run_id, run_reason, status, snapshot_status FROM analysis_runs'))
        assert {row.id: tuple(row)[1:] for row in rows} == {
            origin: (origin, None, 'initial', 'continued', 'unavailable'),
            child: (origin, origin, 'clarification', 'completed', 'incomplete'),
            unrelated: (unrelated, None, 'initial', 'running', 'unavailable'),
        }
        assert connection.execute(sa.text('SELECT run_id, source_version_id FROM analysis_run_sources')).one() == (child, version)
        assert connection.scalar(sa.text('SELECT question_id FROM analysis_decisions')) == origin
        never_attached = connection.scalar(sa.text('SELECT count(*) FROM question_sources'))
        assert never_attached == 0
        migration_file = BACKEND / 'alembic/versions/0010_strategic_questions.py'
        spec = importlib.util.spec_from_file_location('questions_revision', migration_file)
        assert spec and spec.loader
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.backfill(connection)
        assert identity_snapshot(connection) == snapshot
        with pytest.raises(IntegrityError), connection.begin_nested():
            connection.execute(sa.text("""
                INSERT INTO analysis_runs (id, project_id, question_id, domain_id, question, status, current_stage, results)
                VALUES (:id, :project, :question, 'brand_strategy', 'Duplicate', 'pending', 'pending', '{}')
            """), {'id': uuid4(), 'project': project, 'question': unrelated})
        for file_id, category in ((other_file, None), (file, 'portfolio')):
            with pytest.raises(IntegrityError), connection.begin_nested():
                connection.execute(sa.text("""
                    INSERT INTO question_sources (id, project_id, question_id, file_id, attached_by, evidence_category)
                    VALUES (:id, :project, :question, :file, 'fixture', :category)
                """), {'id': uuid4(), 'project': project, 'question': origin, 'file': file_id, 'category': category})
    command.downgrade(cfg, BASE)
    with engine.connect() as connection:
        assert identity_snapshot(connection) == before
        assert connection.scalar(sa.text('SELECT status FROM analysis_runs WHERE id = :id'), {'id': origin}) == 'awaiting_clarification'


def test_active_chain_conflict_rolls_back_without_cancelling(database):
    cfg, engine = database
    command.upgrade(cfg, BASE)
    with engine.begin() as connection:
        _, _, _, origin, child, _, _ = seed_legacy(connection)
        connection.execute(sa.text("UPDATE analysis_runs SET results = jsonb_build_object('restartRunId', CAST(:child AS text)) WHERE id = :origin"),
                           {'child': child, 'origin': origin})
        connection.execute(sa.text("UPDATE analysis_runs SET status = 'running', results = '{}' WHERE id = :child"), {'child': child})
    with pytest.raises(RuntimeError, match='Multiple active legacy runs'):
        command.upgrade(cfg, 'head')
    with engine.connect() as connection:
        assert connection.scalar(sa.text('SELECT version_num FROM alembic_version')) == BASE
        assert connection.scalar(sa.text('SELECT status FROM analysis_runs WHERE id = :id'), {'id': origin}) == 'awaiting_clarification'
        assert connection.scalar(sa.text('SELECT status FROM analysis_runs WHERE id = :id'), {'id': child}) == 'running'


def test_docx_migration_preserves_existing_file_metadata_and_blocks_lossy_downgrade(database):
    cfg, engine = database
    command.upgrade(cfg, HEAD)
    project_id, file_id, docx_id = uuid4(), uuid4(), uuid4()
    with engine.begin() as connection:
        connection.execute(sa.text("""
            INSERT INTO projects (id, title, issue_description, strategy_path, status)
            VALUES (:id, 'Fixture', 'Synthetic question', 'brand', 'draft')
        """), {"id": project_id})
        connection.execute(sa.text("""
            INSERT INTO project_files (id, project_id, original_filename, file_type, size_bytes, storage_key, status)
            VALUES (:id, :project, 'fixture.csv', 'csv', 10, 'fixture.csv', 'uploaded')
        """), {"id": file_id, "project": project_id})
    command.upgrade(cfg, CURRENT_HEAD)
    with engine.begin() as connection:
        assert connection.scalar(sa.text("SELECT file_type FROM project_files WHERE id = :id"), {"id": file_id}) == "csv"
        connection.execute(sa.text("""
            INSERT INTO project_files (id, project_id, original_filename, file_type, size_bytes, storage_key, status)
            VALUES (:id, :project, 'fixture.docx', 'docx', 10, 'fixture.docx', 'uploaded')
        """), {"id": docx_id, "project": project_id})
    with pytest.raises(RuntimeError, match="Cannot downgrade while DOCX files are present"):
        command.downgrade(cfg, HEAD)
    with engine.connect() as connection:
        assert connection.scalar(sa.text("SELECT count(*) FROM project_files")) == 2
