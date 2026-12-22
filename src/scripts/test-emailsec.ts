/**
 * Tests for the EMAIL_SECURITY_GENERAL miner (src/emailsec/auth.ts). Offline: DKIM key parsing.
 * With LIVE=1, also real lookups over DNS over HTTPS.
 *
 *   npx tsx src/scripts/test-emailsec.ts
 *   LIVE=1 npx tsx src/scripts/test-emailsec.ts
 */
import assert from 'node:assert/strict';
import { checkEmailSecurity, parseDkimKey } from '../emailsec/auth.js';

let passed = 0;
const ok = (name: string) => { passed++; console.log(`ok  ${name}`); };
const KEY1024 = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCswi8VP8rPPVuJMaP7pzp5gaoxpyiEwRbrxD1Px0qClqFCXndD57+0SxF7bfBJpjZT80JMztsav7YuSMbnJGVmT4yXFNZjHaF71TZnJoX9hIBe3lCzGPhD7v/d6K0S1PipE1XW7zqqLLvJ+4FXve9s5Q3EiQ+iQkqYTW51CmeOlwIDAQAB';

// A key behind a CNAME into Microsoft 365, split into two strings as DNS over HTTPS returns it.
{
  const k = parseDkimKey('selector1', 'example.com', [
    { type: 5, data: 'selector1-example-com._domainkey.example.onmicrosoft.com.' },
    { type: 16, data: `"v=DKIM1; k=rsa; p=${KEY1024.slice(0, 100)}" "${KEY1024.slice(100)}"` },
  ]);
  assert.ok(k);
  assert.equal(k.service, 'Microsoft 365');
  assert.equal(k.bits, 1024);
  assert.equal(k.key_type, 'rsa');
  assert.equal(k.via, 'selector1-example-com._domainkey.example.onmicrosoft.com');
  ok('CNAME to Microsoft 365, key split across strings');
}
// No v=DKIM1 tag (Mailchimp, SendGrid): still a key.
{
  const k = parseDkimKey('k1', 'example.com', [{ type: 5, data: 'dkim.mcsv.net.' }, { type: 16, data: `"k=rsa; p=${KEY1024}"` }]);
  assert.equal(k?.service, 'Mailchimp');
  ok('a key without v=DKIM1 counts');
}
// A revoked key (empty p=) and a non-DKIM TXT record are not keys.
{
  assert.equal(parseDkimKey('old', 'example.com', [{ type: 16, data: '"v=DKIM1; p="' }]), null);
  assert.equal(parseDkimKey('x', 'example.com', [{ type: 16, data: '"google-site-verification=abc"' }]), null);
  assert.equal(parseDkimKey('x', 'example.com', []), null);
  ok('revoked or absent keys are not keys');
}
// ed25519 and test mode.
{
  const k = parseDkimKey('ed', 'example.com', [{ type: 16, data: '"v=DKIM1; k=ed25519; t=y; p=11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo="' }]);
  assert.equal(k?.key_type, 'ed25519');
  assert.equal(k?.bits, 256);
  assert.equal(k?.testing, true);
  ok('ed25519 key in test mode');
}

if (process.env.LIVE === '1') {
  const gh = await checkEmailSecurity('github.com', 'DKIM');
  assert.equal(gh.lookup_ok, true);
  assert.ok(gh.dkim_selectors.includes('google') && gh.dkim_selectors.includes('selector1') && gh.dkim_selectors.includes('k1'), gh.answer);
  assert.match(gh.answer, /^Yes\. github\.com publishes DKIM keys/);
  assert.doesNotMatch(gh.answer, /verification=/); // the domain's own TXT records are not DKIM records
  ok('live: github.com DKIM keys at google, selector1 and k1');

  const none = await checkEmailSecurity('example.com', 'DKIM');
  assert.equal(none.lookup_ok, false);
  assert.match(none.answer, /^No\. No DKIM key was found/);
  assert.match(none.answer, /null MX/);
  ok('live: example.com has no DKIM key and a null MX');

  const nx = await checkEmailSecurity('no-such-domain-7f3a9c.com', 'DKIM');
  assert.equal(nx.lookup_ok, false);
  assert.equal(nx.dns_status, 'NXDOMAIN');
  ok('live: a domain that does not resolve');

  const spf = await checkEmailSecurity('no-such-domain-7f3a9c.com', 'SPF');
  assert.equal(spf.lookup_ok, false);
  const dmarc = await checkEmailSecurity('paypal.com', 'DMARC');
  assert.equal(dmarc.lookup_ok, true);
  assert.equal(dmarc.dmarc_policy, 'reject');
  ok('live: SPF and DMARC unchanged');
}
console.log(`${passed} passed`);
