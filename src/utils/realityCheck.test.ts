/**
 * Unit tests for Reality Check (tombstone + WAF detection) and Wikipedia closure parser.
 *
 * @package webpulse
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRealityCheckPayload } from '../../lib/reality-check.ts';
import { analyzeWikipediaClosure } from '../../lib/wikipedia.ts';

test('analyzeRealityCheckPayload flags HTTP 200 closure tombstone (bugmenot-style)', () => {
  const html = `
    <!doctype html>
    <html>
      <head><title>BugMeNot has closed</title></head>
      <body>
        <h1>BugMeNot has closed</h1>
        <p>After more than two decades online, BugMeNot ceased operations in November 2026. Thanks for all the years.</p>
      </body>
    </html>
  `;
  const res = analyzeRealityCheckPayload({ httpStatus: 200, html });
  assert.equal(res.outcome, 'tombstone_closed');
  assert.equal(res.httpStatus, 200);
  assert.ok(res.matchedSignals.some((s) => s.includes('closure:')));
});

test('analyzeRealityCheckPayload flags Cloudflare / WAF challenge as waf_blocked', () => {
  const html = `
    <html>
      <head><title>Just a moment...</title></head>
      <body>
        <div>Checking your browser before accessing example.com.</div>
        <script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>
      </body>
    </html>
  `;
  const res = analyzeRealityCheckPayload({
    httpStatus: 403,
    headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
    html,
  });
  assert.equal(res.outcome, 'waf_blocked');
  assert.equal(res.httpStatus, 403);
});

test('analyzeRealityCheckPayload verifies normal active HTML page as live_verified', () => {
  const html = `
    <!doctype html>
    <html>
      <head><title>Acme Cloud — Infrastructure Status &amp; API</title></head>
      <body>
        <main>
          <h1>Build faster with Acme Cloud</h1>
          <p>Documentation, SDKs, uptime metrics, and enterprise pricing for engineering teams.</p>
        </main>
      </body>
    </html>
  `;
  const res = analyzeRealityCheckPayload({ httpStatus: 200, html });
  assert.equal(res.outcome, 'live_verified');
  assert.equal(res.title, 'Acme Cloud — Infrastructure Status & API');
});

test('analyzeRealityCheckPayload does not falsely flag long active article mentioning shutdown deep in body', () => {
  const filler = 'Active engineering documentation and release notes. '.repeat(90);
  const html = `
    <html>
      <head><title>TechDaily News — Cloud Postmortem</title></head>
      <body>
        <h1>Weekly Infrastructure Roundup</h1>
        <p>${filler} Earlier this year a legacy vendor shut down its old endpoint. ${filler}</p>
      </body>
    </html>
  `;
  const res = analyzeRealityCheckPayload({ httpStatus: 200, html });
  assert.equal(res.outcome, 'live_verified');
});

test('analyzeRealityCheckPayload returns inconclusive on empty 200 or 404', () => {
  const emptyRes = analyzeRealityCheckPayload({ httpStatus: 200, html: '   ' });
  assert.equal(emptyRes.outcome, 'inconclusive');

  const notFoundRes = analyzeRealityCheckPayload({
    httpStatus: 404,
    html: '<html><head><title>404 Not Found</title></head><body>Not found</body></html>',
  });
  assert.equal(notFoundRes.outcome, 'inconclusive');
});

test('analyzeWikipediaClosure detects explicit closure phrases, sections, and infobox fields', () => {
  const phraseSig = analyzeWikipediaClosure(
    'BugMeNot was an internet service that ceased operations in November 2026.'
  );
  assert.equal(phraseSig?.closed, true);
  assert.equal(phraseSig?.year, 2026);

  const sectionSig = analyzeWikipediaClosure(
    'ExampleService is a web directory.\n== Closure ==\nThe platform shut down in March 2025.'
  );
  assert.equal(sectionSig?.closed, true);
  assert.equal(sectionSig?.year, 2025);
  assert.equal(sectionSig?.source, 'section_text');

  const infoboxSig = analyzeWikipediaClosure('Short lead text without closure.', {
    status: 'Defunct',
    dissolved: '2024',
  });
  assert.equal(infoboxSig?.closed, true);
  assert.equal(infoboxSig?.year, 2024);
  assert.equal(infoboxSig?.source, 'infobox');
});
