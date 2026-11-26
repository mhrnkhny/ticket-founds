#!/usr/bin/env node
/**
 * Creates (or updates) a cron-job.org job that starts the GitHub "Monitor" workflow every 15 minutes,
 * on the same slots as the GitHub schedule (minutes 3, 18, 33, 48 UTC). GitHub's own cron stays as a backup.
 *
 *   node scripts/setup-external-cron.mjs
 *
 * Reads from the environment / repo-root .env (never printed, never committed):
 *   GH_DISPATCH_TOKEN  fine-grained GitHub token, only this repository, permission "Actions: Read and write"
 *   CRONJOB_API_KEY    cron-job.org → Settings → API key
 *   GH_REPO            optional, default mhrnkhny/ticket-founds
 */
import path from 'node:path';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../.env'));
} catch {
  /* env vars only */
}

const repo = process.env.GH_REPO || 'mhrnkhny/ticket-founds';
const ghToken = process.env.GH_DISPATCH_TOKEN;
const cronKey = process.env.CRONJOB_API_KEY;
const TITLE = 'ticket-monitor-worker';
const dispatchUrl = `https://api.github.com/repos/${repo}/actions/workflows/monitor.yml/dispatches`;
const ghHeaders = {
  Authorization: `Bearer ${ghToken}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'ticket-monitor-cron',
};

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}
if (!ghToken) fail('GH_DISPATCH_TOKEN is missing (see docs/WORKER.md → External scheduler)');
if (!cronKey) fail('CRONJOB_API_KEY is missing (see docs/WORKER.md → External scheduler)');

// 1. The token must be able to start this workflow — test it with one real dispatch.
const probe = await fetch(dispatchUrl, {
  method: 'POST',
  headers: { ...ghHeaders, 'Content-Type': 'application/json' },
  body: JSON.stringify({ ref: 'main', inputs: { source: 'manual' } }),
});
if (probe.status !== 204) {
  fail(
    `GitHub refused the test dispatch (HTTP ${probe.status}). The token needs access to ${repo} with "Actions: Read and write".`,
  );
}
console.log('✓ GitHub token can start the Monitor workflow (a test run was started)');

// 2. Create or update the cron-job.org job.
const cron = (method, p, body) =>
  fetch(`https://api.cron-job.org${p}`, {
    method,
    headers: { Authorization: `Bearer ${cronKey}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const job = {
  title: TITLE,
  url: dispatchUrl,
  enabled: true,
  saveResponses: false,
  requestMethod: 1, // POST
  requestTimeout: 30,
  schedule: {
    timezone: 'UTC',
    expiresAt: 0,
    hours: [-1],
    mdays: [-1],
    months: [-1],
    wdays: [-1],
    minutes: [3, 18, 33, 48],
  },
  extendedData: {
    headers: { ...ghHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { source: 'cron' } }),
  },
  // E-mail the cron-job.org account if GitHub rejects the call 3 times in a row (e.g. the token expired).
  notification: { onFailure: true, onFailureCount: 3, onSuccess: false, onDisable: true },
};

const list = await cron('GET', '/jobs');
if (list.status === 401) fail('cron-job.org rejected the API key (HTTP 401)');
if (list.status === 403)
  fail('cron-job.org API key is IP-restricted and this machine is not allowed (HTTP 403)');
if (!list.ok) fail(`cron-job.org: listing jobs failed (HTTP ${list.status})`);
const existing = (await list.json()).jobs?.find((j) => j.title === TITLE);

let jobId;
if (existing) {
  const r = await cron('PATCH', `/jobs/${existing.jobId}`, { job });
  if (!r.ok) fail(`cron-job.org: updating the job failed (HTTP ${r.status})`);
  jobId = existing.jobId;
  console.log(`✓ cron-job.org job ${jobId} updated`);
} else {
  const r = await cron('PUT', '/jobs', { job });
  if (!r.ok) fail(`cron-job.org: creating the job failed (HTTP ${r.status})`);
  jobId = (await r.json()).jobId;
  console.log(`✓ cron-job.org job ${jobId} created`);
}

const details = await cron('GET', `/jobs/${jobId}`);
if (details.ok) {
  const d = (await details.json()).jobDetails;
  const next = d?.nextExecution ? new Date(d.nextExecution * 1000).toISOString() : 'unknown';
  console.log(
    `✓ enabled=${d?.enabled} schedule=minutes ${d?.schedule?.minutes?.join(',')} UTC, next run ${next}`,
  );
}
