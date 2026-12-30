// The Qonto organization GuestFlow is connected to: its web slug and name, and the address opening Tap to Pay on it
// (specs/sas/sas-card-opens-tap-to-pay.md).
const sdk = require('../sdk');

const { withQonto } = sdk.coreModule('qonto').qontoService;

// Reads the connected organization from Qonto and keeps its web slug and name (the slug stands for an empty name; a core that does
// not read the name yet stores none). An answer to a token replaced meanwhile may name another organization: it is not kept.
async function readOrganization(store, call, origin) {
  let usedToken;
  const { slug, name } = await call(origin, (client, accessToken) => { usedToken = accessToken; return client.getOrganization({ accessToken }); });
  if (slug && store.qontoTokens().accessToken === usedToken) {
    store.storeOrganizationSlug(slug);
    if (name !== undefined) store.storeOrganizationName(name || slug);
  }
  return slug;
}

/**
 * What `online-payment` gives the SAS slot `sas.card`: `{ url, accountName }`, or `null` without a connection or a known organization.
 * The SAS read never waits on a plugin: an unknown slug or name is read in the background and serves the next opening. That read's success
 * says nothing of the failure the operator still has to see on the payments page (`recordSuccess: false`).
 */
function tapToPayCard(store, { withQontoImpl = withQonto, env = process.env } = {}) {
  if (!store.qontoConnected()) return null;
  const slug = store.organizationSlug();
  const name = store.organizationName();
  if (!slug || !name) {
    readOrganization(store, (origin, fn) => withQontoImpl({ settings: store, env, origin, recordSuccess: false }, fn), 'card-app').catch(() => {});
  }
  if (!slug) return null;
  // The amount is a constant that only skips Qonto's help screen (Qonto ignores its value): never the amount due.
  return { url: `qonto://deeplinks?action=charge.payments&organization_slug=${encodeURIComponent(slug)}&amount=12.50`, accountName: name || slug };
}

// A new authorisation may name another organization, which a token refresh never does: the kept one is forgotten before, and again after
// (a read made with the older token may have kept it meanwhile).
function forgettingOrganization(controller, store) {
  return {
    ...controller,
    qontoCallback: async (req, res) => {
      store.forgetOrganization();
      try { return await controller.qontoCallback(req, res); } finally { store.forgetOrganization(); }
    },
  };
}

module.exports = { readOrganization, tapToPayCard, forgettingOrganization };
