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
  assert.equal(keyboardWorkspaceStage('decision', 'ArrowLeft'), 'issue');
  assert.equal(keyboardWorkspaceStage('consultation', 'Home'), 'issue');
  assert.equal(keyboardWorkspaceStage('issue', 'End'), 'decision');
  assert.equal(keyboardWorkspaceStage('issue', 'Tab'), null);
});

test('workspace stages stay mounted while hidden so unsaved form state survives switching', () => {
  const page = readFileSync(resolve(frontendRoot, 'app/projects/[id]/page.tsx'), 'utf8');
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
