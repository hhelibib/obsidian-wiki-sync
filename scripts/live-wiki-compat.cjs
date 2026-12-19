/**
 * Opt-in Wiki.js live probes. Only creates pages with a unique probe prefix;
 * never edits or deletes pages that existed before this run.
 *
 * Required environment: WIKI_JS_BASE_URL, WIKI_JS_SITE_ID, WIKI_JS_API_TOKEN.
 * Optional: WIKI_JS_LOCALE, WIKI_JS_REPORT_PATH, WIKI_JS_VERSION.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BASE_URL = (process.env.WIKI_JS_BASE_URL || '').trim().replace(/\/+$/, '');
const SITE_ID = (process.env.WIKI_JS_SITE_ID || '').trim();
const TOKEN = (process.env.WIKI_JS_API_TOKEN || '').trim();
const LOCALE = (process.env.WIKI_JS_LOCALE || 'en').trim();
const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const PREFIX = `obsidian-wiki-sync-probe-${RUN_ID}`;
const REPORT_PATH = path.resolve(process.env.WIKI_JS_REPORT_PATH || path.join(__dirname, '..', 'artifacts', `wiki-compat-${RUN_ID}.json`));
const createdPageIds = new Set();
const results = {
  startedAt: new Date().toISOString(),
  wikiVersion: process.env.WIKI_JS_VERSION || 'unspecified',
  locale: LOCALE,
  probes: {},
  cleanup: { attempted: false, deleted: 0, failures: [] },
};

function record(name, status, details = {}) {
  results.probes[name] = { status, ...details };
  const label = status === 'passed' ? 'PASS' : status === 'blocked' ? 'BLOCKED' : status === 'unsupported' ? 'UNSUPPORTED' : 'FAIL';
  console.log(`${label} ${name}`);
}

async function api(method, apiPath, payload) {
  const response = await fetch(`${BASE_URL}${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/json',
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, json };
}

function pagePath(suffix = '') {
  return suffix ? `${PREFIX}-${suffix}` : PREFIX;
}

function pagePayload(pagePathValue, content, title = 'Obsidian Wiki Sync probe') {
  return {
    path: pagePathValue,
    title,
    editor: 'markdown',
    content,
    render: '<p>Wiki.js compatibility probe</p>',
    locale: LOCALE,
    publishState: 'draft',
  };
}

async function getPage(pageId) {
  const query = new URLSearchParams({ withContent: 'true', locale: LOCALE });
  return api('GET', `/_api/sites/${encodeURIComponent(SITE_ID)}/pages/${encodeURIComponent(pageId)}?${query}`, undefined);
}

async function createProbe(pagePathValue, content) {
  const response = await api('POST', `/_api/sites/${encodeURIComponent(SITE_ID)}/pages`, pagePayload(pagePathValue, content));
  const id = response.json?.page?.id;
  if (response.status >= 200 && response.status < 300 && id) createdPageIds.add(id);
  return { ...response, pageId: id };
}

async function cleanup() {
  results.cleanup.attempted = true;
  for (const pageId of createdPageIds) {
    try {
      const response = await api('DELETE', `/_api/sites/${encodeURIComponent(SITE_ID)}/pages/${encodeURIComponent(pageId)}`, undefined);
      if (response.status >= 200 && response.status < 300) results.cleanup.deleted += 1;
      else results.cleanup.failures.push({ status: response.status });
    } catch {
      results.cleanup.failures.push({ status: 'request-error' });
    }
  }
  results.cleanup.status = results.cleanup.failures.length ? 'failed' : 'passed';
}

async function runProbes() {
  const who = await api('GET', '/_api/users/whoami', undefined);
  record('authentication', who.status === 200 ? 'passed' : 'failed', { httpStatus: who.status });
  if (who.status !== 200) return;

  const marker = `probe-${RUN_ID}`;
  const content = [
    '<!-- obsidian-wiki-sync:metadata:start -->',
    '```yaml',
    'obsidian-wiki-sync-metadata:',
    '  schemaVersion: 1',
    '  properties:',
    `    stamp: "${marker}"`,
    '    aliases:',
    '      - "测试属性"',
    '```',
    '<!-- obsidian-wiki-sync:metadata:end -->',
    '',
    `# ${marker}`,
    '',
    'Temporary page created by scripts/live-wiki-compat.cjs.',
  ].join('\n');
  const created = await createProbe(pagePath(), content);
  if (!created.pageId) {
    record('create-probe', 'failed', { httpStatus: created.status });
    return;
  }
  record('create-probe', 'passed', { httpStatus: created.status });

  const read = await getPage(created.pageId);
  const readContent = read.json?.content;
  record('metadata-roundtrip', read.status === 200 && readContent === content ? 'passed' : 'failed', {
    httpStatus: read.status,
    exactContentMatch: readContent === content,
    markerPreserved: typeof readContent === 'string' && readContent.includes(marker),
  });

  const newPath = pagePath('move-target');
  const update = await api('PATCH', `/_api/sites/${encodeURIComponent(SITE_ID)}/pages/${encodeURIComponent(created.pageId)}`,
    pagePayload(newPath, content));
  const returnedId = update.json?.page?.id;
  if (returnedId) createdPageIds.add(returnedId);
  const afterMove = await getPage(created.pageId);
  if (afterMove.json?.id) createdPageIds.add(afterMove.json.id);
  const movedPath = afterMove.json?.path;
  const moveStatus = update.status >= 400 ? 'failed' : movedPath === newPath ? 'passed' : 'unsupported';
  record('page-move', moveStatus, {
    httpStatus: update.status,
    pathChanged: movedPath === newPath,
    pageIdStable: afterMove.json?.id === created.pageId,
    observedPath: movedPath === newPath ? newPath : 'did-not-match-request',
  });

  // Probe the same path with casing changed only. The prefix and all other
  // characters stay identical so this cannot be mistaken for a different page.
  const alternateCasePath = PREFIX.toUpperCase();
  const caseProbe = await createProbe(alternateCasePath, `# ${marker}`);
  const caseBehavior = caseProbe.status === 409
    ? 'case-insensitive-uniqueness'
    : caseProbe.pageId
      ? 'alternate-case-page-created'
      : 'inconclusive';
  record('path-case', caseBehavior === 'inconclusive' ? 'failed' : 'passed', {
    httpStatus: caseProbe.status,
    behavior: caseBehavior,
  });

  results.probes.conditionalWrites = {
    status: 'not-tested',
    note: 'No documented CAS/ETag support is assumed. Cross-client concurrency requires separate validation.',
  };
}

async function main() {
  if (!BASE_URL || !SITE_ID || !TOKEN) {
    results.finishedAt = new Date().toISOString();
    results.overall = 'blocked';
    results.configuration = 'Set WIKI_JS_BASE_URL, WIKI_JS_SITE_ID, and WIKI_JS_API_TOKEN.';
    await writeReport();
    console.error('Set WIKI_JS_BASE_URL, WIKI_JS_SITE_ID, and WIKI_JS_API_TOKEN.');
    process.exitCode = 2;
    return;
  }

  try {
    await runProbes();
  } catch (error) {
    record('runner', 'failed', { error: error?.name === 'TypeError' ? 'network-or-transport-error' : 'unexpected-error' });
  } finally {
    await cleanup();
    results.finishedAt = new Date().toISOString();
    const states = Object.values(results.probes).map((probe) => probe.status);
    results.overall = states.includes('failed') || results.cleanup.status !== 'passed' ? 'failed' : 'passed';
    await writeReport();
  }
  if (results.overall !== 'passed') process.exitCode = 1;
}

async function writeReport() {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(results, null, 2) + '\n', 'utf8');
  console.log(`Report: ${REPORT_PATH}`);
}

main().catch(async () => {
  results.overall = 'failed';
  results.finishedAt = new Date().toISOString();
  await writeReport();
  process.exitCode = 1;
});
