// specs/sas/sas-card-opens-tap-to-pay.md — the address opening Tap to Pay on the connected organization. Qonto is stubbed. Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');

const { createQontoProvider } = require('../provider');
const { createSettingsStore } = require('../settingsStore');

function providerOver(answer, initial = {}) {
  const values = new Map(Object.entries(initial));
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

test('a slug kept before the name existed still works: the name is read, the slug stands for it while unreadable', async () => {
  const initial = { qontoOrganizationSlug: 'acme-1' };
  assert.deepEqual(await providerOver(new Error('down'), initial).provider.onSiteCardApp(), { url: url('acme-1'), accountName: 'acme-1' });
  assert.equal((await providerOver({ slug: 'acme-1', name: 'ACME' }, initial).provider.onSiteCardApp()).accountName, 'ACME');
  assert.equal((await providerOver({ slug: 'acme-1', name: '' }, initial).provider.onSiteCardApp()).accountName, 'acme-1');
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
