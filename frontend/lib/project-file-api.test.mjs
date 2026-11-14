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
