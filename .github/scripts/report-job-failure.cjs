// report-job-failure.cjs — says loudly that a scheduled job broke. CommonJS because
// actions/github-script loads it with require() and package.json says "type": "module".
//
// Used by privacy-scan.yml and evals.yml through actions/github-script. The Python
// job writes a JSON summary saying what went wrong; this turns it into a GitHub
// issue. Titles carry no run number, so a problem that lasts a month is one issue
// with four comments rather than four issues.
//
// The summary is read straight from disk, not from an artifact. On 25 Oct 2026 the
// artifact upload itself failed with the storage quota full.
const fs = require('node:fs');
const path = require('node:path');

/** Newest `<prefix>*.json` in `dir`, or null if there is none or it can't be read. */
function latestSummary(dir, prefix) {
  try {
    const newest = fs.readdirSync(dir)
      .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
      .sort()
      .pop();
    return newest ? JSON.parse(fs.readFileSync(path.join(dir, newest), 'utf8')) : null;
  } catch {
    return null;
  }
}

/**
 * Decide the issue's title and body. `fallback` covers a job that died before it
 * wrote a summary (bad secrets, a failed install, a kill during setup), and a
 * summary reporting a healthy run, which means a different step failed. It says
 * so rather than inventing numbers.
 */
function planIssue({ context, summary, fallback }) {
  const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`;
  const explained = Boolean(summary && summary.issue_title && summary.outcome !== 'ok');
  const lead = explained
    ? summary.issue_body
    : [fallback.body, summary && summary.issue_body].filter(Boolean).join('\n\n');
  return {
    title: explained ? summary.issue_title : fallback.title,
    body: [lead, '', `- Run: ${runUrl}`, `- Trigger: ${context.eventName}`].join('\n'),
  };
}

/** Comment on the open issue with this title, or open one if there isn't one. */
async function reportJobFailure({ github, context, summary, fallback, labels = ['scanner', 'automated'] }) {
  const { title, body } = planIssue({ context, summary, fallback });
  const { owner, repo } = context.repo;
  const { data: open } = await github.rest.issues.listForRepo({
    owner, repo, state: 'open', labels: labels.join(','), per_page: 100,
  });
  const existing = open.find((issue) => issue.title === title && !issue.pull_request);
  if (existing) {
    await github.rest.issues.createComment({ owner, repo, issue_number: existing.number, body });
    return;
  }
  await github.rest.issues.create({ owner, repo, title, body, labels });
}

module.exports = { latestSummary, planIssue, reportJobFailure };
