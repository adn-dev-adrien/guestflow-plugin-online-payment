// specs/sas/sas-card-opens-tap-to-pay.md — the address opening Tap to Pay on the connected organization. Qonto is stubbed. Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');

const { tapToPayCard, forgettingOrganization } = require('../organization');
const { createSettingsStore } = require('../settingsStore');

const CONNECTED = { qontoAccessTokenEncrypted: 'at', qontoRefreshTokenEncrypted: 'rt' };

function cardOver(answer, initial = {}) {
  const values = new Map(Object.entries({ ...CONNECTED, ...initial }));
  const store = createSettingsStore({
    settings: { get: (k) => values.get(k) || '', set: (k, v) => values.set(k, v), raw: (k) => values.get(k) || '' },
    core: () => ({}),
  });
  let reads = 0;
  const client = { getOrganization: async () => { reads += 1; if (answer instanceof Error) throw answer; return answer; } };
  const card = () => tapToPayCard(store, { withQontoImpl: async (opts, fn) => { assert.equal(opts.recordSuccess, false); return fn(client, 'at'); } });
  return { card, store, reads: () => reads };
}

const settled = () => new Promise(setImmediate);
const url = (slug) => `qonto://deeplinks?action=charge.payments&organization_slug=${slug}&amount=12.50`;

test('rules 3, 8 — the first opening does not wait for Qonto; the next one has the address, and the organization is read once', async () => {
  const { card, reads } = cardOver({ slug: 'acme 1&2', name: 'ACME' });
  assert.equal(card(), null);
  await settled();
  assert.deepEqual(card(), { url: url('acme%201%262'), accountName: 'ACME' });
  await settled();
  assert.equal(reads(), 1);
});

test('rule 8 — an organization that cannot be read, or without a slug, gives null; so does a missing connection, without a read', async () => {
  for (const answer of [new Error('network down'), { slug: null, name: 'ACME' }]) {
    const { card } = cardOver(answer);
    card();
    await settled();
    assert.equal(card(), null);
  }
  const { card, reads } = cardOver({ slug: 'acme-1' }, { qontoRefreshTokenEncrypted: '', qontoOrganizationSlug: 'acme-1' });
  assert.equal(card(), null);
  assert.equal(reads(), 0);
});

test('a slug kept before the name existed: the address at once, the name from the next opening', async () => {
  const nextName = async (answer) => {
    const { card } = cardOver(answer, { qontoOrganizationSlug: 'acme-1' });
    assert.deepEqual(card(), { url: url('acme-1'), accountName: 'acme-1' });
    await settled();
    return card().accountName;
  };
  assert.equal(await nextName({ slug: 'acme-1', name: 'ACME' }), 'ACME');
  assert.equal(await nextName({ slug: 'acme-1', name: '' }), 'acme-1');
  assert.equal(await nextName(new Error('down')), 'acme-1');
});

test('a core that does not read the name yet stores none', async () => {
  const { card, store } = cardOver({ slug: 'acme-1' });
  card();
  await settled();
  assert.equal(card().accountName, 'acme-1');
  assert.equal(store.organizationName(), '');
});

test('an answer arriving after a reconnection is not kept: it may name the previous organization', async () => {
  let answer;
  const { card, store } = cardOver(new Promise((resolve) => { answer = resolve; }));
  card();
  store.storeQontoTokens({ accessToken: 'other', refreshToken: 'r', expiresAt: '' });
  answer({ slug: 'previous', name: 'PREVIOUS' });
  await settled();
  assert.equal(store.organizationSlug(), '');
});

test('the organization is forgotten by another connection and by a new authorisation, never by a token refresh', async () => {
  const kept = { qontoOrganizationSlug: 'acme-1', qontoOrganizationName: 'ACME' };
  const names = (store) => [store.organizationSlug(), store.organizationName()];
  const refreshed = cardOver({}, kept).store;
  refreshed.storeQontoTokens({ accessToken: 'a2', refreshToken: 'r2', expiresAt: '' });
  assert.deepEqual(names(refreshed), ['acme-1', 'ACME']);

  const other = cardOver({}, kept).store;
  other.storeQontoConnection({ connectionId: 'other' });
  assert.deepEqual(names(other), ['', '']);

  const authorised = cardOver({}, kept).store;
  const controller = forgettingOrganization({ qontoCallback: async () => {
    assert.deepEqual(names(authorised), ['', '']);
    authorised.storeOrganizationSlug('acme-1');
    authorised.storeQontoTokens({ accessToken: 'b', refreshToken: 'rb', expiresAt: '' });
  } }, authorised);
  await controller.qontoCallback({}, {});
  assert.deepEqual(names(authorised), ['', '']);
  assert.equal(authorised.qontoTokens().accessToken, 'b');
});
