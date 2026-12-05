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
  strategicAssessment: 'شواهد بازیابی‌شده تأییدنشده‌اند.', evidenceAssessment: 'شواهد محدود و تأییدنشده است.',
  contradictions: [], calculationStatus: 'unsupported', calculationNotes: ['no supported calculation'], evidence: [evidence],
  inferences: ['اعتماد نیازمند بررسی بیشتر است.'],
  alternatives: [{ title: 'پژوهش تکمیلی', description: 'مصاحبه انجام دهید.',
    rationale: 'شکاف اطلاعاتی باقی است.', citedSourceIds: [evidenceId], citedCalculationIds: [], risks: ['هزینه زمانی'] },
  { title: 'آزمایش محدود پیام', description: 'دو پیام را با گروه کوچکی بسنجید.',
    rationale: 'این گزینه مداخله‌ای متفاوت و قابل بازبینی است.', citedSourceIds: [], citedCalculationIds: [], risks: ['نتیجه تعمیم‌پذیر نیست'] }],
  assumptions: ['نمونه نماینده مشتریان است.'], missingInformation: ['تاریخ نظرسنجی'],
  limitations: ['جست‌وجو واژگانی است.'], completenessStatus: 'complete', omittedFields: [],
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

test('partial consultation preserves returned text and reports omitted fields explicitly', async () => {
  const partial = {
    strategicAssessment: 'ارزیابی محدود بر اساس پرسش مدیر.', evidenceAssessment: null,
    evidence: [], inferences: [], alternatives: [], contradictions: [], assumptions: [],
    missingInformation: [], limitations: ['هیچ نتیجه عددی تأییدشده‌ای تولید نشد.'],
    completenessStatus: 'partial',
    omittedFields: ['alternatives', 'evidence_assessment', 'evidence_source_ids'],
    calculationEvidence: null, calculationStatus: 'unsupported', calculationNotes: [],
  };
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse(partial));
  const result = await api.consult(projectId, 'پرسش راهبردی');
  assert.equal(result.completenessStatus, 'partial');
  assert.equal(result.strategicAssessment, partial.strategicAssessment);
  assert.equal(result.evidenceAssessment, null);
  assert.deepEqual(result.alternatives, []);
  assert.deepEqual(result.omittedFields, partial.omittedFields);
});

test('partial consultation safely accepts a skipped assessment stage without an assessment', async () => {
  const partial = {
    ...consultation, strategicAssessment: null, evidenceAssessment: null,
    evidence: [], alternatives: [], inferences: [], contradictions: [], assumptions: [],
    missingInformation: [], limitations: ['ارزیابی این نوبت کامل نشد.'],
    completenessStatus: 'partial', omittedFields: ['strategic_assessment', 'alternatives'],
  };
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse(partial));
  const result = await api.consult(projectId, 'پرسش');
  assert.equal(result.strategicAssessment, null);
  assert.deepEqual(result.omittedFields, partial.omittedFields);
});

test('partial consultation still rejects a single incomplete alternative', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    ...consultation,
    completenessStatus: 'partial', omittedFields: ['assumptions'],
    alternatives: [consultation.alternatives[0]],
  }));
  await assert.rejects(api.consult(projectId, 'پرسش'), error => error.code === 'invalid_response');
});

test('calculation request stays separate and an executed result is validated with project provenance', async () => {
  const fileId = '6a1ce1ad-c9ec-49ec-8865-8dfec16b334a';
  let body;
  const api = createStrategyApi('http://localhost:8000/api/v1', async (_url, init) => {
    body = JSON.parse(init.body);
    return jsonResponse({ ...consultation, calculationStatus: 'executed', evidence: [], calculationEvidence: {
      calculationId: 'calc:fixed-id', question: 'جمع درآمد', plan: { fileId, fileName: 'sales.csv', operation: 'sum' }, result: { sum: 150 },
      provenance: { projectId, fileId, fileName: 'sales.csv', sourceRowCount: 2, matchedRowCount: 2, usedRowCount: 2 },
    } });
  });
  const result = await api.consult(projectId, 'چه تصمیمی مناسب است؟', { question: 'جمع revenue', fileId, valueColumn: 'revenue' });
  assert.deepEqual(body, { question: 'چه تصمیمی مناسب است؟', calculationRequest: { question: 'جمع revenue', fileId, valueColumn: 'revenue' } });
  assert.equal(result.calculationEvidence.result.sum, 150);
});

test('nonexecuted calculation outcome is returned without parsing it as consultation', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    status: 'needs_clarification', question: 'مجموع فروش', plan: null, candidates: [], result: null,
    provenance: null, reasons: ['ستون عددی را مشخص کنید'], errorCode: null,
  }));
  const result = await api.consult(projectId, 'چه کنیم؟', { question: 'مجموع فروش' });
  assert.equal(result.status, 'needs_clarification');
  assert.equal(result.reasons[0], 'ستون عددی را مشخص کنید');
});

test('calculation provenance from another project is rejected', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({ ...consultation, evidence: [],
    calculationEvidence: { calculationId: 'calc:fake', question: 'sum', plan: { fileId: 'file' }, result: { sum: 1 },
      provenance: { projectId: 'another-project', fileId: 'file' } },
  }));
  await assert.rejects(api.consult(projectId, 'question'), error => error.code === 'invalid_response');
});

test('consultation preserves analysis status and cited contradiction provenance', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    ...consultation,
    contradictions: [{ description: 'دو منبع مقدار متفاوتی گزارش می‌کنند.', sourceIds: [evidenceId], calculationIds: [] }],
  }));
  const result = await api.consult(projectId, 'پرسش راهبردی');
  assert.equal(result.calculationStatus, 'unsupported');
  assert.equal(result.contradictions[0].sourceIds[0], evidenceId);
});

test('consultation rejects fewer than two alternatives and fabricated contradiction sources', async () => {
  const oneAlternative = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    ...consultation, alternatives: [consultation.alternatives[0]],
  }));
  await assert.rejects(oneAlternative.consult(projectId, 'پرسش'), error => error.code === 'invalid_response');
  const fabricatedSource = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse({
    ...consultation, contradictions: [{ description: 'اختلاف', sourceIds: ['foreign-source'], calculationIds: [] }],
  }));
  await assert.rejects(fabricatedSource.consult(projectId, 'پرسش'), error => error.code === 'invalid_response');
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

test('persistent decision submits the UUID belonging to the selected run and project', async () => {
  const calls = [];
  const api = createStrategyApi('http://localhost:8000/api/v1', async (url, init) => {
    calls.push([url, init]);
    if (url.endsWith('/alternatives')) {
      return Response.json([
        { id: 'foreign', ordinal: 1, projectId: 'other', runId: 'run' },
        { id: 'correct', ordinal: 1, projectId: 'project', runId: 'run' },
      ]);
    }
    return Response.json({});
  });
  await api.saveRunDecision('project', 'run', 1, '', 'rationale');
  assert.match(calls[1][0], /projects\/project\/analysis-runs\/run\/decisions$/);
  assert.deepEqual(JSON.parse(calls[1][1].body), { alternativeId: 'correct', rationale: 'rationale' });
});

test('reopening a persistent run rejects a mismatched project', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async () =>
    Response.json([{ id: 'run', question: 'Question', projectId: 'other', status: 'failed', results: {} }]));
  await assert.rejects(api.reopenRun('project'), { code: 'invalid_response' });
});

test('adaptive runs request investigation and keep only project-matched tool arithmetic', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async (_url, init) => {
    assert.equal(JSON.parse(init.body).adaptive, true);
    return Response.json({ id: 'run', question: 'Question', projectId, status: 'awaiting_clarification',
      results: { investigation: { clarification: 'Confirm the unit', steps: [{ status: 'failed' }],
        verifiedCalculations: [
          { executionId: 'valid', result: { sum: 4 }, provenance: { projectId } },
          { executionId: 'foreign', result: { sum: 5 }, provenance: { projectId: 'other' } },
        ] } } });
  });
  const result = await api.startRun(projectId, 'Question', true);
  assert.equal(result.investigation.clarification, 'Confirm the unit');
  assert.deepEqual(result.investigation.calculations.map(item => item.id), ['valid']);
});

test('continuation posts manager response to the originating run', async () => {
  const api = createStrategyApi('http://localhost:8000/api/v1', async (url, init) => {
    assert.ok(url.endsWith('/analysis-runs/origin/continue'));
    assert.deepEqual(JSON.parse(init.body), { clarificationId: 'clarification', answer: 'Confirmed' });
    return Response.json({ id: 'child', question: 'Original question', projectId, status: 'pending',
      results: { continuation: { originRunId: 'origin' } } });
  });
  const result = await api.continueRun(projectId, 'origin', 'clarification', 'Confirmed');
  assert.equal(result.originRunId, 'origin');
});

test('artifact history validates project scope and integer version', async () => {
  const scope = 'project-a';
  const record = { projectId: scope, id: 'artifact-a', artifactType: 'brand_strategy', currentVersion: 2 };
  const api = createStrategyApi('http://example.test/api/v1', async url => {
    assert.match(url, /\/projects\/project-a\/artifacts$/);
    return Response.json([record]);
  });
  assert.deepEqual(await api.listArtifacts(scope), [{ id: 'artifact-a', type: 'brand_strategy', version: 2 }]);
  record.projectId = 'other-project';
  await assert.rejects(api.listArtifacts(scope), { code: 'invalid_response' });
});

test('language-quality partial consultation can retain all sections', async () => {
  const cleaned = { ...consultation, completenessStatus: 'partial',
    partialReason: 'invalid_script', limitations: ['بخشی از متن مدل نویسه‌های نامعتبر داشت'] };
  const api = createStrategyApi('http://localhost:8000/api/v1', async () => jsonResponse(cleaned));
  const result = await api.consult(projectId, 'پرسش راهبردی');
  assert.equal(result.partialReason, 'invalid_script');
  assert.equal(result.alternatives.length, 2);
  assert.deepEqual(result.omittedFields, []);
});
