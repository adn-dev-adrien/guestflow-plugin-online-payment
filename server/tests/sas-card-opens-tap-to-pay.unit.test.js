// specs/sas/sas-card-opens-tap-to-pay.md — the address opening Tap to Pay on the connected organization. Qonto is stubbed. Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');

const { createQontoProvider } = require('../provider');
const { createSettingsStore } = require('../settingsStore');

function providerOver(answer, initial = {}) {
  const values = new Map(Object.entries({ qontoAccessTokenEncrypted: 'at', ...initial }));
  const store = createSettingsStore({
    settings: { get: (k) => values.get(k) || '', set: (k, v) => values.set(k, v), raw: (k) => values.get(k) || '' },
    core: () => ({}),
  });
  const calls = [];
  const client = {
    getOrganization: async () => {
      calls.push('organization');
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  const provider = createQontoProvider({ settings: store, withQontoImpl: async (_opts, fn) => fn(client, 'at') });
  return { provider, store, calls };
}

const url = (slug) => `qonto://deeplinks?action=charge.payments&organization_slug=${slug}&amount=12.50`;

test('rule 3 — the address carries the encoded slug and the constant amount; the organization is read once, then kept', async () => {
  const { provider, calls } = providerOver({ slug: 'acme 1&2', name: 'ACME' });
  const expected = { url: url('acme%201%262'), accountName: 'ACME' };
  assert.deepEqual(await provider.onSiteCardApp(), expected);
  assert.deepEqual(await provider.onSiteCardApp(), expected);
  assert.equal(calls.length, 1);
});

test('rule 8 — an organization that cannot be read, or without a slug, gives null', async () => {
  assert.equal(await providerOver(new Error('network down')).provider.onSiteCardApp(), null);
  assert.equal(await providerOver({ slug: null, name: 'ACME' }).provider.onSiteCardApp(), null);
});

test('a slug kept before the name existed: the address at once, the name from the next opening', async () => {
  const initial = { qontoOrganizationSlug: 'acme-1' };
  const nextName = async (answer) => {
    const { provider } = providerOver(answer, initial);
    assert.deepEqual(await provider.onSiteCardApp(), { url: url('acme-1'), accountName: 'acme-1' });
    await new Promise(setImmediate);
    return (await provider.onSiteCardApp()).accountName;
  };
  assert.equal(await nextName({ slug: 'acme-1', name: 'ACME' }), 'ACME');
  assert.equal(await nextName({ slug: 'acme-1', name: '' }), 'acme-1');
  assert.equal(await nextName(new Error('down')), 'acme-1');
});

test('a core that does not read the name yet stores none', async () => {
  const { provider, store } = providerOver({ slug: 'acme-1' });
  assert.equal((await provider.onSiteCardApp()).accountName, 'acme-1');
  assert.equal(store.organizationName(), '');
});

test('an answer arriving after a reconnection is not kept: it may name the previous organization', async () => {
  let answer;
  const { provider, store } = providerOver(new Promise((resolve) => { answer = resolve; }));
  const opening = provider.onSiteCardApp();
  store.storeQontoTokens({ accessToken: 'other', refreshToken: 'r', expiresAt: '' });
  answer({ slug: 'previous', name: 'PREVIOUS' });
  assert.equal(await opening, null);
  assert.equal(store.organizationSlug(), '');
});

test('the name is forgotten with the slug', () => {
  const { store } = providerOver({}, { qontoOrganizationSlug: 'acme-1', qontoOrganizationName: 'ACME' });
  store.storeQontoConnection({ connectionId: 'other' });
  assert.equal(store.organizationSlug(), '');
  assert.equal(store.organizationName(), '');
});

test('a slow Qonto never holds the SAS: null after the wait, kept for the next opening', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer;
  const { provider } = providerOver(new Promise((resolve) => { answer = resolve; }));
  const first = provider.onSiteCardApp();
  t.mock.timers.tick(3000);
  assert.equal(await first, null);
  answer({ slug: 'acme-1', name: 'ACME' });
  await new Promise(setImmediate);
  assert.equal((await provider.onSiteCardApp()).accountName, 'ACME');
});
