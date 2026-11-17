import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createProjectApi, DidrahApiError } = require('../.api-test-build/project-api.js');

const sampleProject = {
  id: 'f58f0c85-5f1a-48d8-a3c9-a28a4a526eaa',
  title: 'تقویت جایگاه برند',
  issueDescription: 'تقویت جایگاه برند در بازار جدید',
  strategyPath: 'brand',
  status: 'draft',
  createdAt: '2026-11-14T10:00:00Z',
  updatedAt: '2026-11-14T10:00:00Z',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('create sends the issue to the backend and returns its project', async () => {
  let call;
  const api = createProjectApi('http://localhost:8000/api/v1/', async (url, init) => {
    call = { url, init };
    return jsonResponse(sampleProject, 201);
  });

  const project = await api.create(sampleProject.issueDescription);

  assert.equal(call.url, 'http://localhost:8000/api/v1/projects');
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(JSON.parse(call.init.body), { issueDescription: sampleProject.issueDescription });
  assert.equal(project.id, sampleProject.id);
});

test('list and get use the corresponding backend endpoints', async () => {
  const urls = [];
  const api = createProjectApi('http://localhost:8000/api/v1', async url => {
    urls.push(url);
    return jsonResponse(url.endsWith('/projects') ? [sampleProject] : sampleProject);
  });

  assert.equal((await api.list()).length, 1);
  assert.equal((await api.get(sampleProject.id)).title, sampleProject.title);
  assert.deepEqual(urls, [
    'http://localhost:8000/api/v1/projects',
    `http://localhost:8000/api/v1/projects/${sampleProject.id}`,
  ]);
});

test('project rename uses the existing project-scoped PATCH contract', async () => {
  let call;
  const renamed = { ...sampleProject, title: 'نام روشن پروژه' };
  const api = createProjectApi('http://localhost:8000/api/v1', async (url, init) => {
    call = { url, init };
    return jsonResponse(renamed);
  });
  const project = await api.update(sampleProject.id, { title: 'نام روشن پروژه' });
  assert.equal(call.url, `http://localhost:8000/api/v1/projects/${sampleProject.id}`);
  assert.equal(call.init.method, 'PATCH');
  assert.deepEqual(JSON.parse(call.init.body), { title: 'نام روشن پروژه' });
  assert.equal(project.title, renamed.title);
});

test('structured backend errors are exposed as Persian API errors', async () => {
  const api = createProjectApi('http://localhost:8000/api/v1', async () => jsonResponse({
    error: { code: 'database_unavailable', message: 'Database operation failed' },
  }, 503));

  await assert.rejects(api.list(), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.equal(error.status, 503);
    assert.match(error.message, /پایگاه داده/);
    return true;
  });
});

test('connection and malformed response failures do not fall back to local storage', async () => {
  const disconnectedApi = createProjectApi('http://localhost:8000/api/v1', async () => {
    throw new TypeError('network unavailable');
  });
  await assert.rejects(disconnectedApi.list(), error => error.code === 'connection_error');

  const malformedApi = createProjectApi('http://localhost:8000/api/v1', async () => jsonResponse({ items: [] }));
  await assert.rejects(malformedApi.list(), error => error.code === 'invalid_response');
});

test('a stalled project-list request aborts and reports an actionable timeout', async () => {
  let requestSignal;
  const api = createProjectApi('http://localhost:8000/api/v1', (_url, init) => {
    requestSignal = init.signal;
    return new Promise(() => {});
  }, 10);

  await assert.rejects(api.list(), error => {
    assert.ok(error instanceof DidrahApiError);
    assert.equal(error.code, 'request_timeout');
    assert.match(error.message, /زمان مناسب نرسید/);
    return true;
  });
  assert.equal(requestSignal.aborted, true);
});
