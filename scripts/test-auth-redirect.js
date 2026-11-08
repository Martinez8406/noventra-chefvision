import assert from 'node:assert/strict';
import { buildAuthRedirectUrl, resolveAuthRedirect } from '../lib/authRedirect.js';

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

const preview = 'https://noventra-chefvision-git-c-d39cd7-koniuszkomarcin-4155s-projects.vercel.app';

check('current origin keeps a path so the Vercel glob can match', () => {
  assert.equal(buildAuthRedirectUrl({ origin: preview }), `${preview}/`);
});

check('preview redirect is not rewritten to production', () => {
  const url = resolveAuthRedirect(preview, 'https://app.chefvision.pl');
  assert.equal(url, `${preview}/`);
  assert.equal(url.includes('app.chefvision.pl'), false);
});

check('keeps the page path and query from the address the user is on', () => {
  const url = buildAuthRedirectUrl({
    origin: preview,
    pathname: '/',
    search: '?next=cennik',
  });
  assert.equal(url, `${preview}/?next=cennik`);
});

check('rejects a non-http redirect', () => {
  assert.equal(buildAuthRedirectUrl({ origin: 'javascript:alert(1)' }), '');
});

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nauth redirect tests passed');
