from uuid import uuid4, uuid5, UUID

import pytest
import sqlalchemy as sa

from app.models.analysis_run import AnalysisRun
from app.models.intelligence import PersistedAlternative
from test_question_runs import attach, run_workspace  # noqa: F401
from test_questions import engine  # noqa: F401
from test_question_decisions import decide, start


@pytest.mark.parametrize(('status', 'label', 'next_step', 'run_state'), [
    (None, 'پیش‌نویس · منتظر داده', 'attach_sources', None),
    ('running', 'در حال بررسی', 'running', 'running'),
    ('awaiting_clarification', 'منتظر شما', 'answer', 'blocked'),
    ('awaiting_decision', 'آماده تصمیم', 'compare', 'complete_limited'),
    ('completed', 'تصمیم ثبت شد', 'done', 'complete_limited'),
    ('failed', 'بررسی کامل نشد', 'failed', 'failed'),
])
def test_workspace_state_snapshots(run_workspace, engine, status, label, next_step, run_state):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    if status:
        attach(client, path, file('market.csv'))
        rid = start(client, path)
        if status == 'completed':
            assert decide(client, path, rid, managerDecision='Recorded choice').status_code == 201
        with engine.begin() as conn:
            table = AnalysisRun.__table__
            data = conn.scalar(sa.select(table.c.results).where(table.c.id == rid))
            if status == 'awaiting_clarification':
                data['clarificationRequest'] = {'id': str(uuid5(UUID(rid), 'clarification')), 'question': 'Which period?',
                                                'responseType': 'manager_context'}
            if status in {'running', 'awaiting_clarification', 'failed'}:
                data.pop('response', None)
                conn.execute(sa.delete(PersistedAlternative).where(PersistedAlternative.run_id == rid))
            if status == 'awaiting_decision':
                data['response']['assumptions'] = ['Recorded assumption']
                data['response']['limitations'] = ['Backend caveat']
                data['response']['missingInformation'] = ['Missing sample size']
                data['response']['calculationEvidence'] = {
                    'calculationId': 'calc:fixture', 'result': {'sum': 12.5, 'groups': [{'value': 'North', 'sum': 3.5}]},
                    'provenance': {'sourceUnit': 'kg', 'fileName': 'market.csv', 'filters': []},
                }
            conn.execute(sa.update(AnalysisRun).where(AnalysisRun.id == rid).values(status=status, results=data))
    response = client.get(path + '/workspace')
    assert response.status_code == 200, response.text
    detail = response.json()
    project = client.get(base + '/workspace').json()
    assert (detail['question']['stateLabel'], detail['nextStep']['kind'],
            detail['run']['state'] if detail['run'] else None) == (label, next_step, run_state)
    assert detail['decisionEligibility']['eligible'] is (status == 'awaiting_decision')
    assert detail['canStart'] is (status in {'awaiting_decision', 'completed', 'failed'})
    assert project['questions'][0]['stateLabel'] == label
    assert project['manager'] is None and project['today'] is None and not project['isSample']
    assert [item['id'] for item in project['domains'] if item['availability'] == 'live'] == ['brand_strategy']
    assert detail['evidenceLinks'] is detail['evidenceGaps'] is detail['sourcePreview'] is None
    assert detail['chat'] == detail['criteria'] == []
    assert (detail['decision'] is not None) is (status == 'completed')
    assert len(project['decisions']) == (1 if status == 'completed' else 0)
    assert client.get(f'{base}/questions/{uuid4()}/workspace').status_code == 404
    if status == 'awaiting_decision':
        number = detail['numbers']['calc:fixture:sum']
        assert (number['value'], number['unit'], number['provenance']['filters']) == (12.5, 'kg', [])
        group = detail['numbers']['calc:fixture:groups.0.sum']
        assert (group['value'], group['group'], group['unit']) == (3.5, 'North', 'kg')
        assert detail['assumptions'] == ['Recorded assumption']
        assert detail['run']['limitations'] == ['Backend caveat']
        assert detail['missingInformation'] == ['Missing sample size']
        finding_text = [segment['t'] for item in detail['findings'] for segment in item['text']]
        assert finding_text
        assert not {'Recorded assumption', 'Backend caveat', 'Missing sample size'} & set(finding_text)
        assert [item['title'] for item in detail['options']] == ['Research', 'Pilot']
    else:
        assert detail['numbers'] == {}
    if status is None:
        assert project['sources'] == detail['findings'] == detail['options'] == []


def test_newer_run_requires_acknowledgement_and_review_filters_status(run_workspace, engine):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    attach(client, path, file('market.csv'))
    older, newer = start(client, path), start(client, path)
    rejected = decide(client, path, older, managerDecision='Older decision')
    assert rejected.status_code == 409
    assert rejected.json() == {'code': 'newer_run_available', 'runId': newer}
    accepted = decide(client, path, older, managerDecision='Older decision', acknowledgeNewerRun=True)
    assert accepted.status_code == 201, accepted.text
    assert accepted.json()['content']['acknowledgeNewerRun'] is True
    for status, expected in (
        ('running', False), ('failed', False), ('cancelled', False), ('awaiting_clarification', False),
        ('partial', True), ('awaiting_decision', True), ('completed', True),
    ):
        with engine.begin() as conn:
            conn.execute(sa.update(AnalysisRun).where(AnalysisRun.id == newer).values(status=status))
        assert client.get(path + '/review').json()['newerRunThanDecision'] is expected
