// specs/accounting/qonto-bank-reconciliation.md rules 31a-31d — what a « Paiements en personne » credit must never confirm alone: money that came by
// a payment link, the transfer half of a split payment, an acompte whose method nobody recorded. Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, USER, addReservation, credit, build, reset, dayAt } = require('./reconciliationFixture');

require('../../sdk/registry').configure({ isActive: () => true, allows: () => true });

const BATCH_DAY = dayAt(-11);
const EVE = dayAt(-12);

test.beforeEach(() => {
  reset();
  ['bank_reconciliation_sale_payments', 'standalone_sale_payments', 'standalone_sales'].forEach((t) => db.prepare(`DELETE FROM ${t}`).run());
});

const batch = (id, cents, dayIso = BATCH_DAY) => credit(id, cents, {
  settledAt: `${dayIso}T06:00:00.000Z`, label: 'Paiements facturés', counterpartyName: 'Paiements facturés',
  reference: `Paiements-En-Personne-${dayIso.split('-').reverse().join('-')}`,
});
let linkSeq = 0;
const link = (reservationId, type, cents, { status = 'paid', basket = null } = {}) => {
  linkSeq += 1;
  return db.prepare(`INSERT INTO payment_links (reservationId, type, providerLinkId, url, amountCents, currency, status, createdAt, paidAt, basketJson)
    VALUES (?, ?, ?, 'https://pay.example.test', ?, 'EUR', ?, ?, ?, ?)`)
    .run(reservationId, type, `pl_w${linkSeq}`, cents, status, `${EVE} 10:00:0${linkSeq % 10}`, status === 'paid' ? `${EVE}T10:05:00Z` : null, basket && JSON.stringify(basket)).lastInsertRowid;
};
const setup = (credits) => {
  const ctx = build();
  ctx.transactions.upsertMany(credits, { bankAccountId: 'acc-1' });
  return ctx.controller;
};
const lines = () => db.prepare('SELECT transactionId, reservationId, ledgerKey, amountCents FROM bank_reconciliation_lines ORDER BY id').all();
const creditOf = (controller, id) => controller.list({ view: 'todo' }).body.credits.find((c) => c.transactionId === id);
const itemsOf = (controller, id) => ['todo', 'waiting', 'done'].flatMap((view) => controller.list({ view }).body.items).filter((i) => i.reservation.id === id);

test('rule 31a — an acompte paid by a « full » link is no card payment taken on site', async () => {
  const id = addReservation({
    finalPrice: 500, depositAmount: 100, depositPaid: 1, depositPaidDate: EVE, balanceAmount: 400, balancePaid: 1, balancePaidDate: EVE,
  });
  link(id, 'full', 50000);
  const controller = setup([batch('b', 10000)]);
  await controller.readNow();
  assert.deepEqual(lines(), []);
  assert.equal(creditOf(controller, 'b').status, 'unmatched');
});

test('rule 31a — a paid link hidden behind a newer cancelled one still says the money came online', async () => {
  const id = addReservation({ finalPrice: 0, balanceAmount: 0, complementAmount: 30, complementPaid: 1, complementPaidDate: EVE });
  link(id, 'complement', 3000);
  link(id, 'complement', 3000, { status: 'cancelled' });
  const controller = setup([batch('b', 3000)]);
  await controller.readNow();
  assert.deepEqual(lines(), []);
});

for (const platform of ['direct', 'Airbnb']) {
  test(`rules 8, 31b — a deferred complement the note link carried is expected once (${platform})`, async () => {
    const id = addReservation({
      platform, finalPrice: 0, balanceAmount: 0, complementAmount: 40, complementPaid: 1, complementPaidDate: EVE, complementDeferredToCheckout: 1,
    });
    link(id, 'complement', 4000, { basket: { source: 'guestNote', ref: '3', carries: ['complement'] } });
    const controller = setup([batch('b', 4000)]);
    await controller.readNow();
    assert.deepEqual(lines(), []);
    assert.equal(itemsOf(controller, id).some((i) => i.ledgerKey.startsWith('checkoutComplement')), false);
  });
}

test('rule 31a — the transfer half of a split payment is never taken for a second card payment', async () => {
  const settlements = require('../../sdk').coreModule('paymentSettlementsModel').buildModel(db);
  const id = addReservation({ finalPrice: 0, balanceAmount: 0, complementAmount: 100, complementPaid: 1, complementPaidDate: EVE });
  settlements.insert({
    reservationId: id, targetKind: 'bucket', targetKey: 'complement', paidDate: EVE, dueCents: 10000, parts: [{ kind: 'complement', amountCents: 10000 }],
    lines: [{ method: 'card', amountCents: 5000, internal: 0 }, { method: 'transfer', amountCents: 5000, internal: 0 }],
  });
  const controller = setup([batch('b', 5000)]);
  const { proposal } = itemsOf(controller, id).find((i) => i.proposal);
  assert.equal(controller.confirmAll({ proposalIds: [proposal.id], user: USER }).body.confirmed.length, 1);
  build().transactions.upsertMany([batch('next', 5000, dayAt(-10))], { bankAccountId: 'acc-1' });
  await controller.readNow();
  assert.deepEqual(lines().map((l) => l.transactionId), ['b']);
  assert.equal(creditOf(controller, 'next').status, 'unmatched');
});

test('rule 31a — an acompte marked by hand with no method is proposed, never confirmed alone', async () => {
  const id = addReservation({ finalPrice: 90, depositAmount: 90, depositPaid: 1, depositPaidDate: EVE, balanceAmount: 0 });
  const controller = setup([batch('b', 9000)]);
  await controller.readNow();
  assert.deepEqual(lines(), []);
  assert.equal(itemsOf(controller, id).find((i) => i.proposal).proposal.confidence, 'probable');
});

test('rule 31a — a sale paid the same day by card and by link counts its card money once, whole', () => {
  const saleId = db.prepare('INSERT INTO standalone_sales (soldAt, totalCents, status) VALUES (?, ?, ?)').run(`${EVE}T10:00:00Z`, 11000, 'paid').lastInsertRowid;
  const pay = db.prepare(`INSERT INTO standalone_sale_payments (saleId, paidAt, tendersJson, receivedCents, shortfallCents, source, recordedAt) VALUES (?, ?, ?, ?, 0, ?, ?)`);
  const card = (cents, source) => pay.run(saleId, EVE, JSON.stringify([{ method: 'card', amountCents: cents }]), cents, source, `${EVE}T10:00:00Z`);
  card(8000, null);
  card(3000, 'payment-link:999');
  const { proposal } = creditOf(setup([batch('b', 8000)]), 'b');
  assert.equal(proposal.amountCents, 8000);
});

test('rule 31d — a batch GuestFlow cannot explain does not keep the next one from confirming itself', async () => {
  const id = addReservation({ finalPrice: 0, balanceAmount: 0, complementAmount: 50, complementPaid: 1, complementPaidDate: BATCH_DAY });
  const controller = setup([batch('unknown', 20000), batch('next', 5000, dayAt(-10))]);
  await controller.readNow();
  assert.deepEqual(lines(), [{ transactionId: 'next', reservationId: id, ledgerKey: 'complement', amountCents: 5000 }]);
});
