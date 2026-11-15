import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createStrategyApi, DidrahApiError } = require('../.api-test-build/strategy-api.js');

const projectId = 'f58f0c85-5f1a-48d8-a3c9-a28a4a526eaa';
const evidenceId = '2a1ce1ad-c9ec-49ec-8865-8dfec16b334a';
const evidence = {
  sourceId: evidenceId, projectId, fileId: '2b1ce1ad-c9ec-49ec-8865-8dfec16b334a',
  fileName: 'survey.pdf', kind: 'document_passage', matchedTerms: ['اعتماد'],
  excerpt: 'مشتریان نسبت به برند تردید دارند.', method: 'standard', qualityStatus: 'unverified',
  qualityWarnings: [], pageNumber: 2, startLine: null, endLine: null, sheetIndex: null,
  sheetName: null, rowCount: null, columnCount: null, columns: null, observations: null,
  concerns: null, verified: false, retrievalEligible: false,
};
const consultation = {
  strategicAssessment: 'شواهد بازیابی‌شده تأییدنشده‌اند.', evidence: [evidence],
  inferences: ['اعتماد نیازمند بررسی بیشتر است.'],
  alternatives: [{ title: 'پژوهش تکمیلی', description: 'مصاحبه انجام دهید.',
    rationale: 'شکاف اطلاعاتی باقی است.', citedSourceIds: [evidenceId], risks: ['هزینه زمانی'] }],
  assumptions: ['نمونه نماینده مشتریان است.'], missingInformation: ['تاریخ نظرسنجی'],
  limitations: ['جست‌وجو واژگانی است.'],
};
const decision = {
  id: '3a1ce1ad-c9ec-49ec-8865-8dfec16b334a', projectId,
  selectedAlternative: 'پژوهش تکمیلی', managerDecision: null,
  managerRationale: 'اطلاعات کافی نداریم.', consultationQuestion: 'چطور اعتماد را تقویت کنیم؟',
  createdAt: '2026-11-15T09:30:00Z',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('consult calls the project-scoped endpoint and validates camelCase response fields', async () => {
  let call;
  const api = createStrategyApi('http://localhost:8000/api/v1', async (url, init) => {
    call = { url, init };
    return jsonResponse(consultation);
  });
  const result = await api.consult(projectId, 'چطور اعتماد را تقویت کنیم؟');
  assert.equal(call.url, `http://localhost:8000/api/v1/projects/${projectId}/strategy/consult`);
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(JSON.parse(call.init.body), { question: 'چطور اعتماد را تقویت کنیم؟' });
  assert.equal(result.strategicAssessment, consultation.strategicAssessment);
  assert.equal(result.evidence[0].sourceId, evidenceId);
  assert.equal(result.alternatives[0].citedSourceIds[0], evidenceId);
});

test('decision create and list use the project routes and preserve manager field names', async () => {
  const calls = [];
  const api = createStrategyApi('http://localhost:8000/api/v1', async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
    return jsonResponse(init?.method === 'POST' ? decision : [decision], init?.method === 'POST' ? 201 : 200);
  });
  const created = await api.createDecision(projectId, {
    selectedAlternative: 'پژوهش تکمیلی', managerRationale: 'اطلاعات کافی نداریم.',
    consultationQuestion: 'چطور اعتماد را تقویت کنیم؟',
  });
  const listed = await api.listDecisions(projectId);
  assert.equal(created.id, decision.id);
  assert.equal(listed[0].managerRationale, decision.managerRationale);
  assert.deepEqual(calls.map(call => [call.url, call.method]), [
    [`http://localhost:8000/api/v1/projects/${projectId}/decisions`, 'POST'],
    [`http://localhost:8000/api/v1/projects/${projectId}/decisions`, 'GET'],
  ]);
  assert.deepEqual(JSON.parse(calls[0].body), {
    selectedAlternative: 'پژوهش تکمیلی', managerRationale: 'اطلاعات کافی نداریم.',
    consultationQuestion: 'چطور اعتماد را تقویت کنیم؟',
  });
});

test('malformed consultation and project-mismatched evidence are rejected', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({ ...consultation, evidence: [{ ...evidence, projectId: 'other-project' }] }));
  await assert.rejects(api.consult(projectId, 'پرسش'), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.equal(error.code, 'invalid_response');
    return true;
  });
  const malformed = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({ strategicAssessment: 'ناقص' }));
  await assert.rejects(malformed.consult(projectId, 'پرسش'), error => error.code === 'invalid_response');
});

test('unverified evidence flags must remain false in consultation responses', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    ...consultation, evidence: [{ ...evidence, retrievalEligible: true }],
  }));
  await assert.rejects(api.consult(projectId, 'پرسش'), error => error.code === 'invalid_response');
});

test('missing LLM configuration receives a clear Persian error', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    error: { code: 'http_503', message: 'LLM provider is not configured' },
  }, 503));
  await assert.rejects(api.consult(projectId, 'پرسش'), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.match(error.message, /پیکربندی نشده/);
    return true;
  });
});
