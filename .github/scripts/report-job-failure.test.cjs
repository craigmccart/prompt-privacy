// Run: node --test .github/scripts/report-job-failure.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { latestSummary, planIssue, reportJobFailure } = require('./report-job-failure.cjs');

const CONTEXT = {
  serverUrl: 'https://github.com',
  runId: 42,
  eventName: 'schedule',
  repo: { owner: 'craigmccart', repo: 'PromptPrivacy' },
};
const FALLBACK = { title: '🚨 Weekly privacy scan failed', body: 'No summary was written.' };

function fakeGithub(openIssues = []) {
  const calls = { created: [], commented: [] };
  return {
    calls,
    rest: {
      issues: {
        listForRepo: async () => ({ data: openIssues }),
        create: async (args) => calls.created.push(args),
        createComment: async (args) => calls.commented.push(args),
      },
    },
  };
}

test('opens a new issue when none with that title is open', async () => {
  const github = fakeGithub([{ number: 1, title: 'Something else' }]);
  const summary = { outcome: 'billing', issue_title: '💳 Scan stopped', issue_body: 'Credits ran out.' };

  await reportJobFailure({ github, context: CONTEXT, summary, fallback: FALLBACK });

  assert.equal(github.calls.created.length, 1);
  assert.equal(github.calls.commented.length, 0);
  assert.equal(github.calls.created[0].title, '💳 Scan stopped');
  assert.match(github.calls.created[0].body, /Credits ran out\./);
  assert.match(github.calls.created[0].body, /actions\/runs\/42/);
  assert.deepEqual(github.calls.created[0].labels, ['scanner', 'automated']);
});

test('adds to the open issue rather than opening one a week', async () => {
  const github = fakeGithub([{ number: 7, title: '💳 Scan stopped' }]);
  const summary = { outcome: 'billing', issue_title: '💳 Scan stopped', issue_body: 'Still out of credit.' };

  await reportJobFailure({ github, context: CONTEXT, summary, fallback: FALLBACK });

  assert.equal(github.calls.created.length, 0);
  assert.equal(github.calls.commented.length, 1);
  assert.equal(github.calls.commented[0].issue_number, 7);
  assert.match(github.calls.commented[0].body, /Still out of credit\./);
});

test('a pull request with the same title is not mistaken for the issue', async () => {
  const github = fakeGithub([{ number: 9, title: '💳 Scan stopped', pull_request: {} }]);
  const summary = { outcome: 'billing', issue_title: '💳 Scan stopped', issue_body: 'x' };

  await reportJobFailure({ github, context: CONTEXT, summary, fallback: FALLBACK });

  assert.equal(github.calls.created.length, 1);
});

test('with no summary it says so, and invents no numbers', () => {
  const plan = planIssue({ context: CONTEXT, summary: null, fallback: FALLBACK });
  assert.equal(plan.title, FALLBACK.title);
  assert.match(plan.body, /No summary was written/);
});

test('a summary that says all was well does not explain the failure', () => {
  // The job failed after the scan finished healthily, say in a later step.
  const summary = { outcome: 'ok', issue_title: 'unused', issue_body: 'All fine.' };
  const plan = planIssue({ context: CONTEXT, summary, fallback: FALLBACK });
  assert.equal(plan.title, FALLBACK.title);
  assert.match(plan.body, /All fine\./);
});

test('reads the newest summary and copes with a missing folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summaries-'));
  fs.writeFileSync(path.join(dir, 'summary_20261001_000000.json'), '{"outcome":"old"}');
  fs.writeFileSync(path.join(dir, 'summary_20261101_000000.json'), '{"outcome":"new"}');
  fs.writeFileSync(path.join(dir, 'report_20261201_000000.md'), 'not a summary');

  assert.equal(latestSummary(dir, 'summary_').outcome, 'new');
  assert.equal(latestSummary(path.join(dir, 'nope'), 'summary_'), null);
});

test('an unreadable summary is treated as no summary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summaries-'));
  fs.writeFileSync(path.join(dir, 'summary_x.json'), '{"outcome":'); // killed mid-write
  assert.equal(latestSummary(dir, 'summary_'), null);
});
