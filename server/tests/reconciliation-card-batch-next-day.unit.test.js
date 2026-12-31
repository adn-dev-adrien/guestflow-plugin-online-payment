// specs/accounting/qonto-bank-reconciliation.md rules 31a-31f — a « Paiements en personne » credit carries the on-site card payments of the
// days before it: searched over 4 days, confirmed alone when the sum leaves no doubt. Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, USER, addReservation, credit, build, reset, row, dayAt, frShort } = require('./reconciliationFixture');
const { buildProposals } = require('../reconciliation/matcher');
const { stateOfReceipt, bankStateOf } = require('../reconciliation/receiptStates');
const { createQontoInvoiceIssuer } = require('../invoiceIssuer');

require('../../sdk/registry').configure({ isActive: () => true, allows: () => true });

const BATCH_DAY = dayAt(-11);
const EVE = dayAt(-12);
const Y = new Date().getFullYear() - 1;

test.beforeEach(() => {
  reset();
  ['bank_reconciliation_sale_payments', 'standalone_sale_payments', 'standalone_sales'].forEach((t) => db.prepare(`DELETE FROM ${t}`).run());
});

const batch = (id, cents, dayIso = BATCH_DAY) => credit(id, cents, {
  settledAt: `${dayIso}T06:00:00.000Z`, label: 'Paiements facturés', counterpartyName: 'Paiements facturés',
  reference: `Paiements-En-Personne-${dayIso.split('-').reverse().join('-')}`,
});
const arrivalPaid = (cents, over = {}) => addReservation({
  finalPrice: 0, balanceAmount: 0, complementAmount: cents / 100, complementPaid: 1, complementPaidDate: EVE, ...over,
});
const departurePaid = (cents, over = {}) => addReservation({
  platform: 'Airbnb', platformGrossAmount: 400, platformPayoutAmount: 400, finalPrice: 400, balanceAmount: 400,
  endOfStayComplementAmount: cents / 100, endOfStayComplementPaid: 1, endOfStayComplementPaidDate: EVE, ...over,
});
function setup(credits) {
  const ctx = build();
  ctx.transactions.upsertMany(credits, { bankAccountId: 'acc-1' });
  return ctx;
}
const lines = () => db.prepare('SELECT transactionId, reservationId, ledgerKey, amountCents, auto FROM bank_reconciliation_lines ORDER BY amountCents').all();
const creditOf = (controller, id) => controller.list({ view: 'todo' }).body.credits.find((c) => c.transactionId === id);
const itemsOf = (controller, reservationId) => ['todo', 'waiting', 'done'].flatMap((view) => controller.list({ view }).body.items)
  .filter((i) => i.reservation.id === reservationId);
function visit(cents, paidAt = EVE) {
  const saleId = db.prepare('INSERT INTO standalone_sales (soldAt, totalCents, status) VALUES (?, ?, ?)').run(`${paidAt}T10:00:00Z`, cents, 'paid').lastInsertRowid;
  return Number(db.prepare(`INSERT INTO standalone_sale_payments (saleId, paidAt, tendersJson, receivedCents, shortfallCents, recordedAt)
    VALUES (?, ?, ?, ?, 0, ?)`).run(saleId, paidAt, JSON.stringify([{ method: 'card', amountCents: cents }]), cents, `${paidAt}T10:00:00Z`).lastInsertRowid);
}

test('rules 31a-31d — a direct complement and an Airbnb end-of-stay complement taken the day before confirm themselves', async () => {
  const direct = arrivalPaid(2520);
  const airbnb = departurePaid(12200);
  const { controller } = setup([batch('b', 14720)]);
  await controller.readNow();
  assert.deepEqual(lines(), [
    { transactionId: 'b', reservationId: direct, ledgerKey: 'complement', amountCents: 2520, auto: 1 },
    { transactionId: 'b', reservationId: airbnb, ledgerKey: 'endOfStayComplement', amountCents: 12200, auto: 1 },
  ]);
  assert.equal(row(airbnb).endOfStayComplementPaidDate, EVE, 'the date the payment was taken stays');
  assert.equal(itemsOf(controller, airbnb).find((i) => i.ledgerKey === 'endOfStayComplement').state, 'reconciled');

  // « Défaire » is not redone.
  assert.equal(controller.undo({ transactionId: 'b', user: USER }).status, 200);
  await controller.readNow();
  assert.deepEqual(lines(), []);
});

test('rule 31a — a Saturday payment is in Monday\'s batch, one 5 days old is not', async () => {
  const saturday = arrivalPaid(5000, { complementPaidDate: dayAt(-13) });
  arrivalPaid(3000, { complementPaidDate: dayAt(-16) });
  const { controller } = setup([batch('b', 5000), batch('old', 3000)]);
  await controller.readNow();
  assert.deepEqual(lines().map((l) => [l.transactionId, l.reservationId]), [['b', saturday]]);
});

test('rule 31a — a transfer or a cheque of the same amount is never chosen', async () => {
  const settlements = require('../../sdk').coreModule('paymentSettlementsModel').buildModel(db);
  ['transfer', 'cheque'].forEach((method) => {
    const id = addReservation({ finalPrice: 0, balanceAmount: 0, complementAmount: 50, complementPaid: 1, complementPaidDate: EVE });
    settlements.insert({
      reservationId: id, targetKind: 'bucket', targetKey: 'complement', paidDate: EVE, dueCents: 5000,
      parts: [{ kind: 'complement', amountCents: 5000 }], lines: [{ method, amountCents: 5000, internal: 0 }],
    });
  });
  const { controller } = setup([batch('b', 5000)]);
  assert.equal(creditOf(controller, 'b').status, 'unmatched');
});

test('rule 31c — two payments of the amount: « probable », nothing confirmed', async () => {
  arrivalPaid(5000);
  departurePaid(5000);
  const { controller } = setup([batch('b', 5000)]);
  await controller.readNow();
  assert.deepEqual(lines(), []);
  const proposed = controller.list({ view: 'todo' }).body.items.filter((i) => i.proposal);
  assert.equal(proposed.length, 1);
  assert.equal(proposed[0].proposal.confidence, 'probable');
});

test('rules 31c, 31d — an outside sale in the batch: proposed only; confirmed, it is recorded once and no later batch counts it', async () => {
  const stay = arrivalPaid(2000);
  const pay = visit(4000);
  const { controller } = setup([batch('b', 6000), batch('next', 4000, dayAt(-10))]);
  await controller.readNow();
  assert.deepEqual(lines(), []);
  const proposal = itemsOf(controller, stay).find((i) => i.proposal).proposal;
  assert.equal(proposal.confidence, 'probable');
  assert.match(proposal.reason, new RegExp(`sur place du ${frShort(EVE)}, dont 1 vente hors séjour`));
  assert.equal(controller.confirmAll({ proposalIds: [proposal.id], user: USER }).body.confirmed.length, 1);
  assert.deepEqual(db.prepare('SELECT transactionId, salePaymentId, amountCents FROM bank_reconciliation_sale_payments').all(),
    [{ transactionId: 'b', salePaymentId: pay, amountCents: 4000 }]);
  assert.equal(creditOf(controller, 'next').status, 'unmatched');
});

test('rule 31b — a platform complement not received, or received in cash, is no receipt and no gap', () => {
  const unpaid = departurePaid(3000, { endOfStayComplementPaid: 0, endOfStayComplementPaidDate: null });
  const cash = departurePaid(3000, { endOfStayComplementPaid: 0, endOfStayComplementPaidCash: 1 });
  const { controller } = setup([]);
  [unpaid, cash].forEach((id) => assert.deepEqual(itemsOf(controller, id).map((i) => i.ledgerKey), ['balance']));
});

const stayReceipt = (over) => ({
  reservationId: 1, ledgerKey: 'complement', label: 'Complément', channel: 'direct', expectedCents: 5000, openCents: 5000,
  paid: true, paidDate: `${Y}-12-31`, cardCents: 5000, reservation: { id: 1 }, ...over,
});
const propose = (receipts, date) => {
  const [y, m, d] = date.split('-');
  const tx = { id: 't', amountCents: 5000, remainingCents: 5000, currency: 'EUR', settledAt: `${date}T06:00:00.000Z`, reference: `Paiements-En-Personne-${d}-${m}-${y}` };
  return buildProposals({ transactions: [tx], receipts }).byTransaction.t.proposal;
};

test('rules 31c, 31f — paid on the 31st, credited on the 1st: certain, then « Rapproché » with no date to fix', () => {
  assert.equal(propose([stayReceipt()], `${Y + 1}-01-01`).confidence, 'sur');
  assert.equal(propose([stayReceipt({ paidDate: `${Y + 1}-01-01` })], `${Y + 1}-01-01`).confidence, 'probable', 'taken on the batch day itself');
  const at = (settledAt, over) => stateOfReceipt({ receipt: stayReceipt(over), lines: [{ amountCents: 5000, settledAt }], today: `${Y + 1}-01-10` });
  const state = at(`${Y + 1}-01-01T06:00:00.000Z`);
  assert.equal(state.key || state.state, 'reconciled');
  assert.match(bankStateOf({ ...state, bank: [] }).label, /^Rapproché/);
  const late = at(`${Y + 1}-01-05T06:00:00.000Z`);
  assert.equal(late.key || late.state, 'date_gap');
});

test('rule 31e — the invoice joins the batch of the day after the payment, never the same day\'s', async () => {
  const of = (reference) => ({ id: reference, reference, settledAt: 'x' });
  const issuerOf = (transactions) => createQontoInvoiceIssuer({
    store: () => ({ qontoConnected: () => true }), iban: () => 'FR76',
    withQontoImpl: (_opts, fn) => fn({
      listBankAccounts: async () => [{ id: 'ba', main: true }], listTransactions: async () => ({ transactions, nextPage: null }),
    }, 'at'),
  });
  const found = await issuerOf([of(`Paiements-En-Personne-02-01-${Y + 1}`), of(`Paiements-En-Personne-31-12-${Y}`), of(`Paiements-En-Personne-01-01-${Y + 1}`)]).findCardBatch(`${Y}-12-31`);
  assert.equal(found.transactionId, `Paiements-En-Personne-01-01-${Y + 1}`);
  assert.equal(await issuerOf([of(`Paiements-En-Personne-31-12-${Y}`), of(`Paiements-En-Personne-05-01-${Y + 1}`)]).findCardBatch(`${Y}-12-31`), null);
});
