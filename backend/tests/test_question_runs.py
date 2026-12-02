from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import UUID, uuid4

import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.principal import AccessContext
from app.db import get_db
from app.main import app, settings as main_settings
from app.models import AnalysisRun, Dataset, Project, ProjectFile
from app.models.document import DocumentExtraction, SourceSegment
from app.models.question import AnalysisRunSource
from app.services import strategy_consultation
from app.services.analytical_tools import dispatch

from test_questions import engine  # noqa: F401
from test_shared_postgres import provider
import pytest


@pytest.fixture
def run_workspace(engine, monkeypatch, tmp_path):
    monkeypatch.setattr(main_settings, 'access_mode', 'local')
    monkeypatch.setattr(main_settings, 'app_environment', 'development')
    monkeypatch.setattr(main_settings, 'file_storage_dir', tmp_path)
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: main_settings)

    def db():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_db, db)
    with Session(engine, expire_on_commit=False) as session:
        project = Project(title='Fixture', issue_description='Synthetic', strategy_path='business')
        session.add(project)
        session.commit()

    def file(name, *, processed=True, document=False):
        with Session(engine, expire_on_commit=False) as session:
            text = 'market planning' if document else 'market,amount\nplanning,5\n'
            kind = 'txt' if document else 'csv'
            storage_key = f'{uuid4()}.{kind}'
            (tmp_path / storage_key).write_text(text)
            saved = ProjectFile(project_id=project.id, original_filename=name, file_type=kind,
                                size_bytes=len(text), storage_key=storage_key,
                                status='processed' if processed else 'uploaded')
            session.add(saved)
            session.flush()
            if processed and document:
                extraction = DocumentExtraction(project_id=project.id, file_id=saved.id, status='extracted',
                                                method='standard', quality_status='unverified', quality_warnings=[])
                session.add(extraction)
                session.flush()
                session.add(SourceSegment(project_id=project.id, file_id=saved.id, extraction_id=extraction.id,
                                          method='standard', ordinal=0, text=text))
            elif processed:
                session.add(Dataset(project_id=project.id, file_id=saved.id, sheet_index=0,
                                    row_count=1, column_count=2, null_count=0, duplicate_row_count=0,
                                    columns=[{'name': 'market', 'dataType': 'string', 'sourceColumnIndex': 1},
                                             {'name': 'amount', 'dataType': 'number', 'sourceColumnIndex': 2}],
                                    observations=[], concerns=[], outcome='processed'))
            session.commit()
            return saved

    monkeypatch.setattr(strategy_consultation, 'complete_json', provider)
    with TestClient(app, client=('127.0.0.1', 50000)) as client:
        base = f'/api/v1/projects/{project.id}'
        response = client.post(base + '/questions', json={
            'title': 'What market planning options are available?', 'domainId': 'brand_strategy',
            'framing': {'context': 'Synthetic exercise'},
        })
        assert response.status_code == 201, response.text
        qid = response.json()['id']
        yield client, base, qid, file


def attach(client, path, file, category=None):
    response = client.post(path + '/sources', json={'fileId': str(file.id), 'evidenceCategory': category})
    assert response.status_code == 201, response.text


def test_readiness_empty_partial_and_full(run_workspace):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    report = client.get(path + '/readiness').json()
    assert report['canStart'] is False
    assert len(report['missing']) == 3 and report['files'] == []
    assert all(not item['attached'] for item in report['needed']['required'])
    response = client.post(path + '/analysis-runs', json={})
    assert response.status_code == 409
    assert response.json()['blockedReason'] == report['blockedReason']
    pending = file('pending.csv', processed=False)
    attach(client, path, pending, 'audience')
    assert client.get(path + '/readiness').json()['files'][0]['readable'] is False
    assert client.post(path + '/analysis-runs', json={}).status_code == 409
    document = file('market.txt', document=True)
    attach(client, path, document, 'organizational_brief')
    partial = client.get(path + '/readiness').json()
    assert partial['canStart'] and [item['category'] for item in partial['missing']] == ['brand_context']
    attach(client, path, file('brand.csv'), 'brand_context')
    full = client.get(path + '/readiness').json()
    assert full['canStart'] and not full['missing']
    assert full['needed']['required'][1]['fileIds'] == [str(pending.id)]
    assert client.post(path + '/archive').status_code == 200
    assert client.post(path + '/analysis-runs', json={}).status_code == 409


def test_explicit_start_records_snapshot_limitations_and_link(run_workspace, engine):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    included = file('market.csv')
    attach(client, path, included, 'audience')
    assert client.post(base + '/analysis-runs', json={'question': 'What market options?'}).status_code == 409
    response = client.post(path + '/analysis-runs', json={})
    assert response.status_code == 201, response.text
    run = response.json()
    assert run['status'] == 'awaiting_decision'
    assert run['questionId'] == qid and run['runReason'] == 'initial'
    assert run['snapshotStatus'] == 'complete'
    assert len(run['results']['limitations']) == 2
    assert 'organizational brief' in run['results']['response']['limitations'][-1]
    assert run['results']['context']['manager_question_context']['framing'] == {'context': 'Synthetic exercise'}
    assert client.get(path).json()['status'] == 'active'
    with Session(engine) as session:
        captured = session.scalar(sa.select(AnalysisRunSource).where(AnalysisRunSource.run_id == run['id']))
        assert captured.file_id == included.id and captured.evidence_category == 'audience'
    followup = client.post(path + '/analysis-runs', json={'reason': 'new_data'})
    assert followup.status_code == 201, followup.text
    assert followup.json()['previousRunId'] == run['id']
    assert followup.json()['runReason'] == 'new_data'


def test_concurrent_starts_and_snapshot_tool_scope(run_workspace, engine, monkeypatch):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    included = file('market.csv')
    attach(client, path, included)
    entered, release = Event(), Event()

    def paused_provider(messages, settings):
        entered.set()
        assert release.wait(timeout=10)
        return provider(messages, settings)

    monkeypatch.setattr(strategy_consultation, 'complete_json', paused_provider)
    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(client.post, path + '/analysis-runs', json={})
        try:
            assert entered.wait(timeout=8), first.result(timeout=1).text
            second = executor.submit(client.post, path + '/analysis-runs', json={}).result(timeout=5)
            assert second.status_code == 409
            assert second.json()['code'] == 'active_run_exists'
            run_id = UUID(second.json()['runId'])
            outside = file('market-later.csv')
            with Session(engine) as session:
                run = session.get(AnalysisRun, run_id)
                assert run is not None
                execution = dispatch(session, run, 'datasets.inspect', {}, main_settings, AccessContext())
                assert execution.status == 'succeeded'
                assert [item['fileId'] for item in execution.result['output']['datasets']] == [str(included.id)]
                failure = dispatch(session, run, 'dataset.calculate', {
                    'fileId': str(outside.id), 'specification': {'operation': 'row_count'},
                }, main_settings, AccessContext())
                assert failure.status == 'failed' and failure.error_code == 'invalid_source_or_scope'
                search = dispatch(session, run, 'evidence.search', {'query': 'market'}, main_settings, AccessContext())
                assert search.status == 'succeeded'
                assert [item['file_id'] for item in search.result['output']['structured_data']] == [str(included.id)]
        finally:
            release.set()
        assert first.result(timeout=8).status_code == 201
    with Session(engine) as session:
        assert session.scalar(sa.select(sa.func.count()).select_from(AnalysisRun).where(
            AnalysisRun.question_id == qid,
        )) == 1


def test_followup_chain_history_invalidation_and_new_sources(run_workspace, monkeypatch):
    import json
    from app.services import investigation

    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    original = file('market.csv')
    attach(client, path, original)
    contexts = []

    def clarify(messages, _settings):
        contexts.append(json.loads(messages[1]['content'])['managerContext'])
        return '{"action":"clarify","question":"What reporting period applies?"}'

    monkeypatch.setattr(investigation, 'complete_json', clarify)
    first = client.post(path + '/analysis-runs', json={'adaptive': True}).json()
    assert first['status'] == 'awaiting_clarification'
    assert client.get(path + '/readiness').json()['newSourcesSinceLatestRun'] == []

    added = file('additional.csv')
    attach(client, path, added)
    assert client.get(path + '/readiness').json()['newSourcesSinceLatestRun'] == [str(added.id)]

    def continue_with(run, answer, prefix):
        reply = client.post(f"{prefix}/analysis-runs/{run['id']}/continue", json={
            'clarificationId': run['results']['clarificationRequest']['id'], 'answer': answer,
        })
        assert reply.status_code == 201, reply.text
        return reply.json()

    second = continue_with(first, 'Fixture answer A', path)
    third = continue_with(second, 'Fixture answer B', base)
    assert [a['answer'] for a in contexts[-1]] == ['Fixture answer A', 'Fixture answer B']
    history = client.get(path + '/analysis-runs').json()
    assert [run['status'] for run in history] == ['awaiting_clarification', 'continued', 'continued']
    assert [run['previousRunId'] for run in history] == [second['id'], first['id'], None]
    assert [run['runReason'] for run in history] == ['clarification', 'clarification', 'initial']
    assert history[0]['id'] == third['id']
    assert {item['fileName'] for item in history[0]['snapshot']} == {'market.csv', 'additional.csv'}
    assert all(len(item['shortHash']) == 12 for item in history[0]['snapshot'])
    assert client.get(path + '/readiness').json()['newSourcesSinceLatestRun'] == []
    answers = client.get(path + '/clarifications').json()
    assert len(answers) == 2
    assert client.post(f"{path}/clarifications/{answers[1]['id']}/invalidate").json()['stillValid'] is False
    restarted = client.post(f"{base}/analysis-runs/{third['id']}/restart")
    assert restarted.status_code == 201, restarted.text
    assert [item['answer'] for item in contexts[-1]] == ['Fixture answer B']
    history = client.get(path + '/analysis-runs').json()
    assert history[0]['previousRunId'] == third['id']
    assert history[0]['runReason'] == 'retry' and history[1]['status'] == 'continued'


def test_persian_readiness_limitations_use_domain_labels(run_workspace, monkeypatch):
    from app.services import investigation

    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    assert client.patch(path, json={'title': 'چه گزینه‌هایی برای توسعه برند داریم؟'}).status_code == 200
    attach(client, path, file('market.csv'), 'audience')
    missing = client.get(path + '/readiness').json()['missing']
    assert missing[0]['code'] == 'missing_required_evidence'
    assert 'شرح سازمان' in missing[0]['impact']
    monkeypatch.setattr(investigation, 'complete_json',
                        lambda *_: '{"action":"clarify","question":"دوره گزارش چیست؟"}')
    run = client.post(path + '/analysis-runs', json={'adaptive': True}).json()
    assert run['results']['limitations'] == [item['impact'] for item in missing]
