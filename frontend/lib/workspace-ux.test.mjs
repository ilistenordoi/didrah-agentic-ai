import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { initialWorkspaceStage, keyboardWorkspaceStage } = require('../.api-test-build/workspace-navigation.js');
const { projectIssueState } = require('../.api-test-build/project-issue.js');
const { toggleFileExpansion } = require('../.api-test-build/file-expansion.js');
const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('workspace opens consultation when the dashboard hands off a question', () => {
  assert.equal(initialWorkspaceStage('  پرسش راهبردی  '), 'consultation');
  assert.equal(initialWorkspaceStage(''), 'issue');
});

test('workspace tabs support RTL arrow keys and Home/End navigation', () => {
  assert.equal(keyboardWorkspaceStage('issue', 'ArrowLeft'), 'evidence');
  assert.equal(keyboardWorkspaceStage('evidence', 'ArrowRight'), 'issue');
  assert.equal(keyboardWorkspaceStage('history', 'ArrowLeft'), 'issue');
  assert.equal(keyboardWorkspaceStage('consultation', 'Home'), 'issue');
  assert.equal(keyboardWorkspaceStage('issue', 'End'), 'history');
  assert.equal(keyboardWorkspaceStage('issue', 'Tab'), null);
});

test('workspace stages stay mounted while hidden so unsaved form state survives switching', () => {
  const page = readFileSync(resolve(frontendRoot, 'app/projects/[id]/legacy/page.tsx'), 'utf8');
  const consultation = readFileSync(resolve(frontendRoot, 'components/strategy-consultation.tsx'), 'utf8');
  assert.match(page, /<FileLibrary projectId=\{project\.id\}\/?>/);
  assert.match(page, /<StrategyConsultation[\s\S]*?activeStage=\{activeStage\}/);
  assert.match(consultation, /hidden=\{activeStage !== 'consultation'\}/);
  assert.match(consultation, /hidden=\{activeStage !== 'decision'\}/);
  assert.match(consultation, /const \[rationale, setRationale\] = useState/);
});

test('issue state distinguishes missing, duplicate-name, and real descriptions', () => {
  assert.equal(projectIssueState('بازنگری برند', ''), 'missing');
  assert.equal(projectIssueState('بازنگری برند', '  بازنگری   برند  '), 'same_as_name');
  assert.equal(projectIssueState('بازنگری برند', 'چطور اعتماد مشتری را بهتر کنیم؟'), 'described');
});

test('expanding one file row keeps other expanded rows open and can collapse it', () => {
  const one = toggleFileExpansion([], 'file-a');
  const two = toggleFileExpansion(one, 'file-b');
  assert.deepEqual(two, ['file-a', 'file-b']);
  assert.deepEqual(toggleFileExpansion(two, 'file-a'), ['file-b']);
});


const { canStartDomain, listStrategicDomains, localDomains, suggestStrategicDomain } =
  require('../.api-test-build/strategic-domains.js');

test('suggestions are conservative and require an independently selected executable domain', () => {
  const question = 'چطور جایگاه‌یابی برند را بهتر کنیم؟';
  assert.equal(suggestStrategicDomain(question), 'brand_strategy');
  assert.equal(suggestStrategicDomain('Brand identity and visual identity'), null);
  assert.equal(suggestStrategicDomain('به چه شواهدی نیاز داریم؟'), null);
  assert.equal(suggestStrategicDomain('چطور استراتژی توسعه محصول را تغییر دهیم؟'), 'product_development');
  assert.equal(canStartDomain(localDomains, ''), false);
  assert.equal(canStartDomain(localDomains, 'product_development'), false);
  assert.equal(canStartDomain(localDomains, 'brand_strategy'), true);
});

test('server domain status gates entry and malformed or unauthorized registries fail closed', async () => {
  const registry = localDomains.map(domain => ({
    id: domain.id, project_path: domain.path, name_fa: domain.label, status: 'contract_only',
  }));
  const base = 'http://example.test/api/v1';
  const domains = await listStrategicDomains(base, async url => {
    assert.equal(url, base + '/strategic-domains');
    return Response.json(registry);
  });
  assert.equal(canStartDomain(domains, 'brand_strategy'), false);
  await assert.rejects(listStrategicDomains(base, async () => Response.json(registry.slice(1))), { code: 'invalid_response' });
  await assert.rejects(listStrategicDomains(base, async () => Response.json({}, { status: 401 })), { status: 401 });
});

test('explicit URL stages restore on reload and outrank a stale handoff', () => {
  assert.equal(initialWorkspaceStage('پرسش جدید', 'history'), 'history');
  assert.equal(initialWorkspaceStage('', 'alternatives'), 'alternatives');
  assert.equal(initialWorkspaceStage('', 'unknown'), 'issue');
  assert.equal(initialWorkspaceStage('پرسش جدید', 'unknown'), 'consultation');
});
