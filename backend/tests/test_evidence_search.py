import asyncio, uuid
from types import SimpleNamespace
from unittest.mock import Mock
from httpx import ASGITransport, AsyncClient
from app.api.routes import evidence
from app.db import get_db
from app.main import app
from app.services.evidence_search import search_project, tokens

P1=uuid.uuid4()
def test_persian_english_token_matching_and_empty():
 assert tokens('برند brand ي ك') == ['برند','brand','ی','ک']
 session=Mock();session.execute.return_value=[]
 result=search_project(session,P1,'brand تصویر')
 assert result['documents']==[] and result['structured_data']==[]

def test_document_quality_and_method_candidates_are_distinct():
 def row(method,ordinal,quality='needs_review'):
  f=SimpleNamespace(id=uuid.uuid4(),original_filename='survey.pdf')
  e=SimpleNamespace(id=uuid.uuid4(),method=method,quality_status=quality,quality_warnings=['ocr_requires_review'] if method=='ocr' else [])
  s=SimpleNamespace(id=uuid.uuid4(),file_id=f.id,method=method,ordinal=ordinal,page_number=2,start_line=None,end_line=None,text='Brand image feedback',extraction_id=e.id)
  return s,e,f
 items=[row('standard',0),row('ocr',0)]
 session=Mock();session.execute.side_effect=[items, []]
 out=search_project(session,P1,'brand image')
 assert [x['method'] for x in out['documents']]==['ocr','standard'] or len(out['documents'])==2
 assert all(not x['retrieval_eligible'] for x in out['documents'])

def test_route_project_isolation_and_validation(monkeypatch):
 session=Mock();app.dependency_overrides[get_db]=lambda:session
 monkeypatch.setattr(evidence,'get_project',lambda db,pid,organization_id=None: None)
 async def call(path):
  async with AsyncClient(transport=ASGITransport(app=app),base_url='http://test') as c:return await c.get(path)
 try:
  assert asyncio.run(call(f'/api/v1/projects/{P1}/evidence/search?q=brand')).status_code==404
  monkeypatch.setattr(evidence,'get_project',lambda *a,**k: object())
  assert asyncio.run(call(f'/api/v1/projects/{P1}/evidence/search?q=')).status_code==422
 finally: app.dependency_overrides.pop(get_db,None)
