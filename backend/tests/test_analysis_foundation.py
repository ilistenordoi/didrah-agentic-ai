from types import SimpleNamespace
from uuid import uuid4
import pytest
from fastapi import HTTPException
from starlette.requests import Request
from app.core.access import local_access, LocalAccessContext
from app.core.config import Settings
from app.repositories.analysis_runs import transition
from app.schemas.analysis_run import AnalysisRunCreate
from app.schemas.question_calculation import QuestionCalculationRead
from app.services import analysis_workflow as workflow
from app.services.domains import DOMAINS
from app.services.llm_provider import ProviderUnavailable

class Session:
    def commit(self): pass
    def refresh(self, item, **kwargs): pass

def test_five_distinct_domain_contracts():
    assert len(DOMAINS) == 5
    assert len({d.project_path for d in DOMAINS.values()}) == 5
    assert [d.id for d in DOMAINS.values() if d.status == 'reference_mvp'] == ['brand_strategy']
    assert len({d.required_evidence for d in DOMAINS.values()}) == 5

@pytest.mark.parametrize('host', ['192.168.1.1', '8.8.8.8', 'unknown'])
def test_remote_access_denied_even_with_forwarded_header(host):
    request = Request({'type':'http', 'client':(host,123), 'headers':[(b'x-forwarded-for',b'127.0.0.1')]})
    with pytest.raises(HTTPException) as exc: local_access(request)
    assert exc.value.status_code == 403

def test_loopback_access():
    assert isinstance(local_access(Request({'type':'http','client':('127.0.0.1',123),'headers':[]})), LocalAccessContext)

def test_illegal_transition_preserves_state():
    run = SimpleNamespace(status='completed', error_code=None)
    with pytest.raises(ValueError): transition(Session(), run, 'running', 'assessment')
    assert run.status == 'completed'

@pytest.mark.parametrize('outcome,expected', [('needs_clarification','awaiting_clarification'),('unsupported','blocked')])
def test_run_checkpoint_and_conditional_status(monkeypatch, outcome, expected):
    run = SimpleNamespace(status='pending', error_code=None)
    monkeypatch.setattr(workflow, 'require_scoped_project', lambda *args: SimpleNamespace(strategy_path='brand'))
    monkeypatch.setattr(workflow, 'create_run', lambda *args: run)
    def consultation(*args, checkpoint, **kwargs):
        checkpoint('assessment', {'assessment': {'strategic_assessment':'synthetic'}})
        return QuestionCalculationRead(question='synthetic question', status=outcome)
    monkeypatch.setattr(workflow, 'consult', consultation)
    result = workflow.execute_run(Session(), uuid4(), AnalysisRunCreate(question='synthetic question'),
                                  Settings(database_url='postgresql://unused'), LocalAccessContext())
    assert result.status == expected
    assert result.results['assessment']['strategic_assessment'] == 'synthetic'
    assert result.results['approval_status'] == 'not_approved'

def test_provider_failure_preserves_checkpoint_without_raw_error(monkeypatch):
    run = SimpleNamespace(status='pending', error_code=None)
    monkeypatch.setattr(workflow, 'require_scoped_project', lambda *args: SimpleNamespace(strategy_path='brand'))
    monkeypatch.setattr(workflow, 'create_run', lambda *args: run)
    def consultation(*args, checkpoint, **kwargs):
        checkpoint('evidence_prepared', {'sources': []})
        raise ProviderUnavailable('sensitive raw error')
    monkeypatch.setattr(workflow, 'consult', consultation)
    result = workflow.execute_run(Session(), uuid4(), AnalysisRunCreate(question='synthetic question'),
                                  Settings(database_url='postgresql://unused'), LocalAccessContext())
    assert result.status == 'failed' and result.error_code == 'provider_unavailable'
    assert result.results['sources'] == []
    assert 'sensitive' not in str(result.results)

def test_unimplemented_domain_refuses_before_creating_run(monkeypatch):
    monkeypatch.setattr(workflow, 'require_scoped_project', lambda *args: SimpleNamespace(strategy_path='business'))
    with pytest.raises(HTTPException) as exc:
        workflow.execute_run(Session(), uuid4(), AnalysisRunCreate(question='synthetic question', domainId='business_strategy'),
                             Settings(database_url='postgresql://unused'), LocalAccessContext())
    assert exc.value.status_code == 409

def test_scope_query_contains_project_and_run_ids():
    from app.repositories.analysis_runs import get_run
    project_id, run_id = uuid4(), uuid4()
    class QuerySession:
        def scalar(self, query):
            params = query.compile().params
            assert project_id in params.values() and run_id in params.values()
            return None
    assert get_run(QuerySession(), project_id, run_id) is None


def test_domain_api_lists_actual_status_without_provider_call():
    import asyncio
    from httpx import ASGITransport, AsyncClient
    from app.main import app
    async def request():
        async with AsyncClient(transport=ASGITransport(app=app, client=('127.0.0.1', 123)), base_url='http://test') as client:
            return await client.get('/api/v1/strategic-domains')
    response = asyncio.run(request())
    assert response.status_code == 200
    assert len(response.json()) == 5
    assert sum(item['status'] == 'reference_mvp' for item in response.json()) == 1


def test_run_api_rejects_remote_before_database_access():
    import asyncio
    from httpx import ASGITransport, AsyncClient
    from app.main import app
    async def request():
        async with AsyncClient(transport=ASGITransport(app=app, client=('192.168.10.2', 123)), base_url='http://test') as client:
            return await client.get(f'/api/v1/projects/{uuid4()}/analysis-runs')
    assert asyncio.run(request()).status_code == 403


def test_project_domain_mismatch_refused(monkeypatch):
    monkeypatch.setattr(workflow, 'require_scoped_project', lambda *args: SimpleNamespace(strategy_path='brand'))
    with pytest.raises(HTTPException) as exc:
        workflow.execute_run(Session(), uuid4(), AnalysisRunCreate(question='synthetic question', domainId='visual_identity'),
                             Settings(database_url='postgresql://unused'), LocalAccessContext())
    assert exc.value.status_code == 409
