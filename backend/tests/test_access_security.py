import hashlib
import json
from uuid import uuid4
import pytest
from fastapi import HTTPException
from starlette.requests import Request
from app.core.config import Settings
from app.core.access import authenticate
from app.services.analytical_tools import ExecutionBudget, BudgetExceeded

def request(headers=(),host='127.0.0.1'):
    return Request({'type':'http','client':(host,100),'headers':headers})

@pytest.mark.parametrize('environment,mode',[('production','local'),('production','token'),('development','token')])
def test_non_development_never_falls_back_to_local(environment,mode):
    settings=Settings(_env_file=None,database_url='postgresql://unused',app_environment=environment,access_mode=mode)
    with pytest.raises(HTTPException) as exc:authenticate(request(),settings)
    assert exc.value.status_code==401

def test_token_principal_comes_from_server_mapping():
    owner=uuid4();token='synthetic-random-token'
    settings=Settings(_env_file=None,database_url='postgresql://unused',access_mode='token',
        access_token_hashes=json.dumps({hashlib.sha256(token.encode()).hexdigest():str(owner)}))
    principal=authenticate(request([(b'authorization',f'Bearer {token}'.encode()),(b'x-project-owner',str(uuid4()).encode())],host='8.8.8.8'),settings)
    assert principal.organization_id==owner

@pytest.mark.parametrize('headers', [[(b'origin',b'https://untrusted.example')],[(b'x-forwarded-for',b'127.0.0.1')]])
def test_local_mode_rejects_cross_origin_and_proxy_headers(headers):
    with pytest.raises(HTTPException):authenticate(request(headers),Settings(_env_file=None,database_url='postgresql://unused'))

def test_provider_and_iteration_budgets_are_hard_call_limits():
    settings=Settings(_env_file=None,database_url='postgresql://unused',max_run_provider_calls=1,max_run_iterations=2)
    budget=ExecutionBudget(settings);budget.provider()
    with pytest.raises(BudgetExceeded):budget.provider()
    budget.step()
    with pytest.raises(BudgetExceeded):budget.step()
