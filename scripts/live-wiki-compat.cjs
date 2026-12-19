/**
 * Live Wiki.js compatibility checks for remaining 0.9.0 items:
 * - Bearer token metadata block round-trip (090-002)
 * - Path case sensitivity probe
 * - Page move pageId stability
 *
 * Usage (PowerShell):
 *   $env:WIKI_JS_API_TOKEN = '<personal access token>'
 *   node scripts/live-wiki-compat.mjs
 *
 * Never prints the token. Writes results under docs/compatibility/.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.WIKI_JS_BASE_URL || 'https://book.selflove.top').replace(/\/+$/, '');
const SITE_ID = process.env.WIKI_JS_SITE_ID || '3aad06dc-0c4d-4547-ad65-bbcfa05bf135';
const LOCALE = process.env.WIKI_JS_LOCALE || 'zh-CN';
const COMPAT_PATH = process.env.WIKI_JS_COMPAT_PATH || 'obsidian-wiki-sync-compat-test';
const TOKEN = (process.env.WIKI_JS_API_TOKEN || '').trim();

const MARKER = 'obsidian-wiki-sync-metadata';
const START = '<!-- obsidian-wiki-sync:metadata:start -->';
const END = '<!-- obsidian-wiki-sync:metadata:end -->';

function fail(msg) {
  console.error('FAIL:', msg);
  process.exitCode = 1;
}

function ok(msg) { console.log('OK:', msg); }

async function api(method, apiPath, body) {
  const res = await fetch(BASE_URL + apiPath, {
    method,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json, text };
}

function buildMetaBlock(props) {
  const yaml = [
    MARKER + ':',
    '  schemaVersion: 1',
    '  properties:',
    ...Object.entries(props).flatMap(([k, v]) => {
      if (typeof v === 'string') return ['    ' + k + ': ' + JSON.stringify(v)];
      if (typeof v === 'boolean' || typeof v === 'number') return ['    ' + k + ': ' + String(v)];
      return ['    ' + k + ': ' + JSON.stringify(v)];
    }),
  ].join('\n');
  return [START, '```yaml', yaml, '```', END].join('\n');
}

async function findPage(wikiPath) {
  const slash = wikiPath.lastIndexOf('/');
  const parent = slash === -1 ? '' : wikiPath.slice(0, slash);
  const q = new URLSearchParams({ locale: LOCALE, types: 'page', depth: '1', limit: '1000' });
  if (parent) q.set('parentPath', parent);
  const tree = await api('GET', '/_api/sites/' + SITE_ID + '/tree?' + q.toString());
  if (tree.status >= 400) throw new Error('tree ' + tree.status);
  const items = Array.isArray(tree.json) ? tree.json : [];
  const match = items.find((item) => {
    if (item.type !== 'page' || !item.id) return false;
    const composed = [item.folderPath, item.fileName].filter(Boolean).join('/');
    return composed === wikiPath;
  });
  return match || null;
}

async function getPage(pageId) {
  const q = new URLSearchParams({ withContent: 'true', locale: LOCALE });
  return api('GET', '/_api/sites/' + SITE_ID + '/pages/' + pageId + '?' + q.toString());
}

async function main() {
  const results = {
    date: new Date().toISOString(),
    baseUrl: BASE_URL,
    siteId: SITE_ID,
    locale: LOCALE,
    tokenConfigured: Boolean(TOKEN),
    tokenLength: TOKEN.length,
    checks: {},
  };

  if (!TOKEN) {
    fail('WIKI_JS_API_TOKEN is not set');
    results.checks.bearer = { status: 'blocked', reason: 'missing env WIKI_JS_API_TOKEN' };
    writeReport(results);
    return;
  }

  const who = await api('GET', '/_api/users/whoami');
  results.checks.whoami = { status: who.status, ok: who.status === 200 };
  if (who.status !== 200) {
    fail('whoami failed: ' + who.status);
    writeReport(results);
    return;
  }
  ok('whoami');

  // --- Bearer metadata round-trip on compat page ---
  const compatHit = await findPage(COMPAT_PATH);
  if (!compatHit?.id) {
    fail('compat page not found: ' + COMPAT_PATH);
    results.checks.bearerMetadata = { status: 'blocked', reason: 'compat page missing' };
  } else {
    const before = await getPage(compatHit.id);
    const beforeContent = before.json?.content || '';
    const stamp = 'ck34-bearer-' + Date.now();
    const meta = buildMetaBlock({
      aliases: ['compat', stamp],
      tags: ['obsidian-wiki-sync', 'compat'],
      custom: { reviewed: true, stamp },
    });
    const body = [
      meta,
      '',
      '# Obsidian Wiki Sync Compat Test',
      '',
      'Bearer round-trip marker: ' + stamp,
      '',
      'Do not delete. Used by plugin compatibility checks.',
    ].join('\n');
    const patch = await api('PATCH', '/_api/sites/' + SITE_ID + '/pages/' + compatHit.id, {
      path: COMPAT_PATH,
      title: before.json?.title || 'Obsidian Wiki Sync Compat Test',
      editor: 'markdown',
      content: body,
      render: 'markdown',
      locale: LOCALE,
      publishState: before.json?.publishState || 'published',
      description: before.json?.description || '',
    });
    const after = await getPage(compatHit.id);
    const afterContent = after.json?.content || '';
    const preserved =
      afterContent.includes(MARKER) &&
      afterContent.includes(START) &&
      afterContent.includes(stamp) &&
      afterContent.includes('schemaVersion: 1');
    results.checks.bearerMetadata = {
      status: patch.status < 400 && preserved ? 'passed' : 'failed',
      pageId: compatHit.id,
      patchStatus: patch.status,
      preservedMarker: afterContent.includes(MARKER),
      preservedComments: afterContent.includes(START) && afterContent.includes(END),
      preservedStamp: afterContent.includes(stamp),
      contentLengthBefore: beforeContent.length,
      contentLengthAfter: afterContent.length,
    };
    if (results.checks.bearerMetadata.status === 'passed') ok('Bearer metadata round-trip');
    else fail('Bearer metadata round-trip');
  }

  // --- Case sensitivity: create CaseProbe page, try alternate case lookup ---
  const casePath = 'obsidian-wiki-sync-case-probe';
  const caseAlt = 'Obsidian-Wiki-Sync-Case-Probe';
  let casePageId = null;
  try {
    const existing = await findPage(casePath);
    if (existing?.id) {
      casePageId = existing.id;
    } else {
      const created = await api('POST', '/_api/sites/' + SITE_ID + '/pages', {
        path: casePath,
        title: 'Case Probe',
        editor: 'markdown',
        content: '# Case Probe\n',
        render: 'markdown',
        locale: LOCALE,
        publishState: 'draft',
      });
      casePageId = created.json?.page?.id || null;
      results.checks.caseCreate = { status: created.status, pageId: casePageId };
    }
    const exact = await findPage(casePath);
    const alt = await findPage(caseAlt);
    const byIdExact = casePageId ? await getPage(casePageId) : null;
    results.checks.pathCase = {
      status: 'recorded',
      createdPath: casePath,
      exactLookupFound: Boolean(exact?.id),
      alternateCaseLookupFound: Boolean(alt?.id),
      alternateCaseSameId: Boolean(exact?.id && alt?.id && exact.id === alt.id),
      storedPath: byIdExact?.json?.path || null,
      conclusion:
        alt?.id && exact?.id && alt.id === exact.id
          ? 'instance treats paths as case-insensitive for tree lookup'
          : !alt?.id
            ? 'alternate case path not found; treat as case-sensitive for mapping (do not fold)'
            : 'alternate case resolved to different id; do not fold',
    };
    ok('path case probe: ' + results.checks.pathCase.conclusion);
  } catch (e) {
    results.checks.pathCase = { status: 'failed', error: String(e && e.message ? e.message : e) };
    fail('path case probe');
  }

  // --- Page move identity: create, move path, compare id ---
  const movePathA = 'obsidian-wiki-sync-move-probe-a';
  const movePathB = 'obsidian-wiki-sync-move-probe-b';
  try {
    // cleanup leftovers
    for (const pth of [movePathA, movePathB]) {
      const hit = await findPage(pth);
      if (hit?.id) await api('DELETE', '/_api/sites/' + SITE_ID + '/pages/' + hit.id);
    }
    const created = await api('POST', '/_api/sites/' + SITE_ID + '/pages', {
      path: movePathA,
      title: 'Move Probe',
      editor: 'markdown',
      content: '# Move Probe\n',
      render: 'markdown',
      locale: LOCALE,
      publishState: 'draft',
    });
    const idBefore = created.json?.page?.id;
    const beforePage = idBefore ? await getPage(idBefore) : null;
    const moved = await api('PATCH', '/_api/sites/' + SITE_ID + '/pages/' + idBefore, {
      path: movePathB,
      title: 'Move Probe',
      editor: 'markdown',
      content: beforePage?.json?.content || '# Move Probe\n',
      render: 'markdown',
      locale: LOCALE,
      publishState: 'draft',
    });
    const idAfter = moved.json?.page?.id;
    const afterPage = idAfter ? await getPage(idAfter) : null;
    const findB = await findPage(movePathB);
    const findA = await findPage(movePathA);
    results.checks.pageMove = {
      status: idBefore && idAfter && idBefore === idAfter ? 'passed' : 'failed',
      pageIdBefore: idBefore || null,
      pageIdAfter: idAfter || null,
      pageIdStable: Boolean(idBefore && idAfter && idBefore === idAfter),
      pathAfter: afterPage?.json?.path || findB && movePathB || null,
      oldPathGone: !findA?.id,
      newPathFound: Boolean(findB?.id),
      revisionFieldsPresent: {
        updatedAt: afterPage?.json?.updatedAt ?? null,
        createdAt: afterPage?.json?.createdAt ?? null,
        hash: afterPage?.json?.hash ?? null,
        revisionId: afterPage?.json?.revisionId ?? afterPage?.json?.revId ?? null,
      },
      note: 'WikiPage type in plugin currently tracks id/path/title/locale/content; extra revision fields recorded if API returns them.',
    };
    // cleanup test pages
    if (idAfter) await api('DELETE', '/_api/sites/' + SITE_ID + '/pages/' + idAfter);
    else if (idBefore) await api('DELETE', '/_api/sites/' + SITE_ID + '/pages/' + idBefore);
    // also cleanup case probe
    if (casePageId) await api('DELETE', '/_api/sites/' + SITE_ID + '/pages/' + casePageId);
    if (results.checks.pageMove.status === 'passed') ok('page move pageId stable');
    else fail('page move pageId stable');
  } catch (e) {
    results.checks.pageMove = { status: 'failed', error: String(e && e.message ? e.message : e) };
    fail('page move');
  }

  writeReport(results);
  console.log('Report written.');
}

function writeReport(results) {
  const outDir = path.join(__dirname, '..', 'docs', 'compatibility');
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'live-verify-result.json');
  fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf8');
  console.log('JSON:', jsonPath);
}

main().catch((e) => {
  console.error('ERROR:', e && e.message ? e.message : e);
  process.exit(1);
});

