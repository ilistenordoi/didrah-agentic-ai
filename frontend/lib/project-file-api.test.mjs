import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createProjectFileApi } = require('../.api-test-build/project-file-api.js');
const { DidrahApiError } = require('../.api-test-build/api-http.js');

const projectId = 'f58f0c85-5f1a-48d8-a3c9-a28a4a526eaa';
const projectFile = {
  id: '2a1ce1ad-c9ec-49ec-8865-8dfec16b334a',
  projectId,
  originalFilename: 'notes.txt',
  fileType: 'txt',
  sizeBytes: 5,
  uploadedAt: '2026-11-14T10:00:00Z',
  status: 'uploaded',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('list requests project-scoped files and validates metadata', async () => {
  let requestedUrl;
  const api = createProjectFileApi('http://localhost:8000/api/v1', async url => {
    requestedUrl = url;
    return jsonResponse([projectFile]);
  });

  const files = await api.list(projectId);

  assert.equal(requestedUrl, `http://localhost:8000/api/v1/projects/${projectId}/files`);
  assert.deepEqual(files, [projectFile]);
});

test('upload sends multipart form data without overriding its boundary header', async () => {
  let call;
  const api = createProjectFileApi('http://localhost:8000/api/v1', async (url, init) => {
    call = { url, init };
    return jsonResponse(projectFile, 201);
  });
  const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });

  const result = await api.upload(projectId, file);

  assert.equal(call.url, `http://localhost:8000/api/v1/projects/${projectId}/files`);
  assert.equal(call.init.method, 'POST');
  assert.ok(call.init.body instanceof FormData);
  assert.equal(call.init.body.get('upload').name, 'notes.txt');
  assert.equal(call.init.headers.has('Content-Type'), false);
  assert.equal(result.status, 'uploaded');
});

test('file upload exposes size and server errors clearly', async () => {
  const api = createProjectFileApi('http://localhost:8000/api/v1', async () => jsonResponse({
    error: { code: 'http_413', message: 'Upload exceeds the configured file size limit' },
  }, 413));

  await assert.rejects(api.upload(projectId, new File(['large'], 'large.csv', { type: 'text/csv' })), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.equal(error.status, 413);
    assert.match(error.message, /اندازه فایل/);
    return true;
  });
});

test('document extraction uses project and file scoped routes', async () => {
  const calls = [];
  const body = { id: null, projectId, fileId: projectFile.id, status: 'not_extracted',
    errorCode: null, extractedAt: null, segmentCount: 0, segments: [] };
  const api = createProjectFileApi('http://localhost:8000/api/v1', async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    return jsonResponse(body);
  });
  await api.extraction(projectId, projectFile.id);
  await api.extract(projectId, projectFile.id);
  assert.deepEqual(calls, [
    { url: `http://localhost:8000/api/v1/projects/${projectId}/files/${projectFile.id}/extraction`, method: 'GET' },
    { url: `http://localhost:8000/api/v1/projects/${projectId}/files/${projectFile.id}/extract`, method: 'POST' },
  ]);
});

test('document extraction exposes API failures', async () => {
  const api = createProjectFileApi('http://localhost:8000/api/v1', async () => jsonResponse({
    error: { code: 'http_422', message: 'No extractable text was found; OCR is not available' },
  }, 422));
  await assert.rejects(api.extract(projectId, projectFile.id), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.equal(error.status, 422);
    return true;
  });
});

test('OCR uses distinct project-file method routes', async () => {
  const calls = [];
  const api = createProjectFileApi('http://localhost:8000/api/v1', async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    return jsonResponse({ id: null, projectId, fileId: projectFile.id, method: 'ocr',
      status: 'not_extracted', qualityStatus: 'unverified', qualityWarnings: [],
      errorCode: null, extractedAt: null, segmentCount: 0, segments: [] });
  });
  await api.extraction(projectId, projectFile.id, 'ocr');
  await api.extract(projectId, projectFile.id, 'ocr');
  assert.equal(calls[0].url, `http://localhost:8000/api/v1/projects/${projectId}/files/${projectFile.id}/extraction?method=ocr`);
  assert.equal(calls[1].url, `http://localhost:8000/api/v1/projects/${projectId}/files/${projectFile.id}/extract?method=ocr`);
  assert.equal(calls[1].method, 'POST');
});

test('readiness inspection accepts only the requested project and file', async () => {
  const report = { projectId, fileId: projectFile.id, status: 'qualified', tables: [{}] };
  const api = createProjectFileApi('http://example.test/api/v1', async (url, init) => {
    assert.equal(url, `http://example.test/api/v1/projects/${projectId}/files/${projectFile.id}/readiness`);
    assert.equal(init.method, 'POST');
    return jsonResponse(report);
  });
  assert.deepEqual(await api.readiness(projectId, projectFile.id), { status: 'qualified', tableCount: 1 });
  report.projectId = 'different-project';
  await assert.rejects(api.readiness(projectId, projectFile.id), { code: 'invalid_response' });
});

test('v2 preparation selects the scoped endpoint for each supported format', async () => {
  const paths = [];
  const api = createProjectFileApi('http://localhost:8000/api/v1', async (url, init) => {
    assert.equal(init?.method, 'POST');
    paths.push(url);
    return jsonResponse(url.endsWith('/process') ? [{}] : { status: 'extracted' });
  });
  for (const fileType of ['csv', 'xlsx', 'pdf', 'docx', 'txt', 'md']) {
    await api.prepare(projectId, { ...projectFile, fileType });
  }
  assert.deepEqual(paths.map(url => url.split('/').at(-1)), ['process', 'process', 'extract', 'extract', 'extract', 'extract']);
  assert.ok(paths.every(url => url.includes(`/projects/${projectId}/files/${projectFile.id}/`)));
  await assert.rejects(api.prepare('foreign', projectFile), { code: 'invalid_response' });
  assert.equal(paths.length, 6);
});

test('unsupported upload types return a Persian error', async () => {
  const api = createProjectFileApi('http://localhost:8000/api/v1', async () => jsonResponse({}, 415));
  await assert.rejects(api.upload(projectId, new File(['data'], 'unsupported.bin')), /نوع فایل پشتیبانی نمی‌شود/);
});
