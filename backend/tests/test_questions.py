import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock
from uuid import uuid4

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app, settings
from app.models import AnalysisRun, Project, ProjectFile, ReadinessReport, SourceVersion
from app.models.question import QuestionEvent, QuestionSource, StrategicQuestion
from app.services import strategy_consultation
from app.services.domains import DOMAINS


@pytest.fixture
def engine():
    url = os.getenv('DIDRAH_TEST_DATABASE_URL')
    if not url:
        pytest.skip('Dedicated PostgreSQL integration URL not supplied')
    parsed = sa.make_url(url)
    if parsed.get_backend_name() != 'postgresql' or not (parsed.database or '').startswith('didrah_phase1b_'):
        pytest.fail('Use a dedicated didrah_phase1b_ PostgreSQL database')
    engine = sa.create_engine(parsed)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def workspace(engine, monkeypatch):
    organization = uuid4()
    with Session(engine, expire_on_commit=False) as session:
        projects = [
            Project(title='Fixture', issue_description='Synthetic', strategy_path='business', organization_id=owner)
            for owner in (organization, organization, uuid4())
        ]
        session.add_all(projects)
        session.flush()
        files = [
            ProjectFile(project_id=project.id, original_filename='fixture.csv', file_type='csv',
                        size_bytes=10, storage_key=str(uuid4()), status='uploaded')
            for project in projects
        ]
        session.add_all(files)
        session.commit()
        project_ids, file_ids = [p.id for p in projects], [f.id for f in files]

    token = 'synthetic-question-fixture'
    monkeypatch.setattr(settings, 'access_mode', 'token')
    monkeypatch.setattr(settings, 'access_token_hashes', SecretStr(json.dumps({
        hashlib.sha256(token.encode()).hexdigest(): str(organization),
    })))

    def session_dependency():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_db, session_dependency)
    provider = Mock(side_effect=AssertionError('Question operations must never call the provider'))
    monkeypatch.setattr(strategy_consultation, 'complete_json', provider)
    with TestClient(app, headers={'Authorization': f'Bearer {token}'}) as client:
        yield client, project_ids, file_ids
    provider.assert_not_called()
    with Session(engine) as session:
        assert session.scalar(sa.select(sa.func.count()).select_from(AnalysisRun).where(
            AnalysisRun.project_id.in_(project_ids),
        )) == 0


def create(client, path, domain='brand_strategy'):
    response = client.post(path, json={'title': '  پرسش راهبردی  ', 'domainId': domain, 'framing': {'context': 'Fixture'}})
    assert response.status_code == 201, response.text
    return response.json()


def test_crud_status_rules_and_events(workspace, engine):
    client, (project, _, private), _ = workspace
    base = f'/api/v1/projects/{project}/questions'
    first = create(client, base)
    second = create(client, base, 'visual_identity')
    assert first['executable'] is True
    assert second['executable'] is False
    assert first['title'] == 'پرسش راهبردی'
    path = f"{base}/{first['id']}"
    first_id = first['id']
    assert client.get(path).json() == first
    assert client.get(f'/api/v1/projects/{private}/questions').status_code == 404
    assert client.get(base, headers={'Authorization': ''}).status_code == 401
    assert client.post(base, json={'title': 'a', 'domainId': 'unknown', 'framing': {}}).status_code == 422
    assert client.patch(path, json={'title': None}).status_code == 422
    edit = client.patch(path, json={'title': 'Edited', 'domainId': 'business_strategy', 'framing': {'context': 'Updated'}})
    assert edit.status_code == 200
    assert edit.json()['executable'] is False
    assert [item['id'] for item in client.get(base).json()] == [first_id, second['id']]
    with engine.begin() as connection:
        connection.execute(sa.update(StrategicQuestion).where(StrategicQuestion.id == first_id).values(status='active'))
    assert client.patch(path, json={'domainId': 'brand_strategy'}).status_code == 409
    assert client.patch(path, json={'framing': {'active': True}}).status_code == 200
    with engine.begin() as connection:
        connection.execute(sa.update(StrategicQuestion).where(StrategicQuestion.id == first_id).values(status='decided'))
    assert client.patch(path, json={'title': 'Rejected'}).status_code == 409
    archived = client.post(path + '/archive').json()
    assert archived['status'] == 'archived'
    assert archived['archivedBy'] == archived['createdBy']
    assert client.post(path + '/archive').json() == archived
    assert client.patch(path, json={'title': 'Rejected'}).status_code == 409
    assert [item['id'] for item in client.get(base).json()] == [second['id']]
    assert client.get(base, params={'status': 'archived'}).json() == [archived]
    with Session(engine) as session:
        events = session.scalars(sa.select(QuestionEvent).where(QuestionEvent.question_id == first_id)
                                 .order_by(QuestionEvent.created_at)).all()
        assert [event.action for event in events] == ['created', 'updated', 'updated', 'archived']
        assert events[1].detail == {
            'old': {'title': first['title'], 'domainId': 'brand_strategy', 'framing': first['framing']},
            'new': {'title': 'Edited', 'domainId': 'business_strategy', 'framing': {'context': 'Updated'}},
        }


def test_sources_scope_soft_detach_and_latest_readiness(workspace, engine):
    client, (project, other, _), (file, other_file, _) = workspace
    base = f'/api/v1/projects/{project}/questions'
    question = create(client, base)
    qid = question['id']
    path = f'{base}/{qid}'
    sources = path + '/sources'
    assert client.get(f'/api/v1/projects/{other}/questions/{qid}').status_code == 404
    assert client.get(f'/api/v1/projects/{other}/questions/{qid}/sources').status_code == 404
    assert client.post(sources, json={'fileId': str(other_file)}).status_code == 404
    assert client.delete(sources + '/' + str(other_file)).status_code == 404
    assert client.post(sources, json={'fileId': str(file), 'evidenceCategory': 'portfolio'}).status_code == 422

    attached = client.post(sources, json={'fileId': str(file), 'evidenceCategory': 'brand_health'})
    assert attached.status_code == 201, attached.text
    assert attached.json()['latestSourceVersion'] is None
    assert attached.json()['readinessStatus'] is None
    assert client.patch(path, json={'domainId': 'visual_identity'}).status_code == 409
    assert client.post(sources, json={'fileId': str(file)}).status_code == 409

    with Session(engine, expire_on_commit=False) as session:
        now = datetime.now(timezone.utc)
        old = SourceVersion(project_id=project, file_id=file, sha256='a' * 64, metadata_snapshot={}, created_at=now)
        new = SourceVersion(project_id=project, file_id=file, sha256='b' * 64, metadata_snapshot={}, created_at=now + timedelta(seconds=1))
        session.add_all([old, new])
        session.flush()
        session.add(ReadinessReport(project_id=project, file_id=file, source_version_id=old.id, report={'status': 'qualified'}))
        session.commit()
        latest = client.get(sources).json()[0]
        assert latest['latestSourceVersion']['id'] == str(new.id)
        assert latest['readinessStatus'] is None
        session.add(ReadinessReport(project_id=project, file_id=file, source_version_id=new.id,
                                    report={'status': 'clarification_required'}))
        session.commit()
        assert client.get(sources).json()[0]['readinessStatus'] == 'clarification_required'

    assert client.delete(sources + '/' + str(file)).status_code == 204
    assert client.get(sources).json() == []
    assert client.patch(path, json={'domainId': 'visual_identity'}).status_code == 200
    assert client.post(sources, json={'fileId': str(file)}).status_code == 201
    assert client.post(path + '/archive').status_code == 200
    assert client.delete(sources + '/' + str(file)).status_code == 409
    with Session(engine) as session:
        rows = session.scalars(sa.select(QuestionSource).where(QuestionSource.question_id == qid)).all()
        assert len(rows) == 2 and sum(row.detached_at is not None for row in rows) == 1
        actions = session.scalars(sa.select(QuestionEvent.action).where(QuestionEvent.question_id == qid)
                                  .order_by(QuestionEvent.created_at)).all()
        assert actions == ['created', 'source_attached', 'source_detached', 'updated', 'source_attached', 'archived']


def test_evidence_category_trigger_matches_domain_registry(engine):
    with engine.connect() as connection:
        definition = connection.scalar(sa.text(
            "SELECT pg_get_functiondef('check_question_source_category()'::regprocedure)"
        ))
    clauses = re.findall(r"WHEN '([^']+)' THEN NEW\.evidence_category IN \(([^)]*)\)", definition)
    assert len(clauses) == len(DOMAINS)
    assert {domain: set(re.findall(r"'([^']+)'", values)) for domain, values in clauses} == {
        identifier: set((*domain.required_evidence, *domain.optional_evidence))
        for identifier, domain in DOMAINS.items()
    }


def test_attach_unique_index_violation_returns_specific_conflict(workspace, monkeypatch):
    from app.repositories import questions

    client, (project, _, _), (file, _, _) = workspace
    base = f'/api/v1/projects/{project}/questions'
    question = create(client, base)
    path = f"{base}/{question['id']}/sources"
    assert client.post(path, json={'fileId': str(file)}).status_code == 201
    monkeypatch.setattr(questions, 'get_attachment', lambda *_args: None)
    duplicate = client.post(path, json={'fileId': str(file)})
    assert duplicate.status_code == 409
    assert duplicate.json()['error']['message'] == 'File is already attached'
