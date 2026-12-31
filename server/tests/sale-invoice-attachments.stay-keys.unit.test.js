// The credits a stay's invoice is joined to, when the reconciliation line is keyed otherwise than the payment: a link paid on a quote or for an installment
// (specs/accounting/qonto-online-payouts.md rule 11), a settlement by cheque or in several transfers (specs/accounting/stay-invoices.md rule 11). Fictional data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, dayAt, reset, addReservation, credit, build } = require('./reconciliationFixture');
const { upV6 } = require('../reconciliation/schema');
const { QONTO_ACQUIRING_SINCE, setAcquiringSinceForTests } = require('../reconciliation/qontoAcquiring');
const { createSaleInvoiceAttachments } = require('../reconciliation/saleInvoiceAttachments');

setAcquiringSinceForTests(QONTO_ACQUIRING_SINCE);
upV6(db);
test.beforeEach(() => { ['sale_invoice_attachments', 'reservation_installments', 'payment_settlements'].forEach((t) => db.prepare(`DELETE FROM ${t}`).run()); reset(); });

const uploads = [];
const attachments = createSaleInvoiceAttachments({
  db, issuer: () => ({ isReady: () => true, attach: async (args) => { uploads.push(args.transactionId); return { attachmentId: 'a' }; } }), invoiceOf: () => ({ invoiceId: 'inv-1' }),
});
test.beforeEach(() => { uploads.length = 0; });

function reconcile(id, reservationId, ledgerKey) {
  build().transactions.upsertMany([credit(id, 50000, { settledAt: `${dayAt(-1)}T06:00:00.000Z` })], { bankAccountId: 'acc-1' });
  db.prepare("INSERT INTO bank_reconciliation_lines (transactionId, reservationId, ledgerKey, amountCents, createdAt) VALUES (?, ?, ?, 50000, datetime('now'))").run(id, reservationId, ledgerKey);
}
const paidLink = ({ reservationId, type, installmentId = null }) => Number(db.prepare(`INSERT INTO payment_links
    (reservationId, type, installmentId, provider, providerLinkId, url, amountCents, currency, status, createdAt, paidAt, providerPaymentId)
  VALUES (?, ?, ?, 'qonto', ?, 'u', 50000, 'EUR', 'paid', datetime('now'), ?, ?)`)
  .run(reservationId, type, installmentId, `L${reservationId}`, `${dayAt(-2)}T10:00:00Z`, `pay-${reservationId}`).lastInsertRowid);
const addInstallment = (stay, number) => Number(db.prepare(`INSERT INTO reservation_installments (reservationId, number, dueDate, amountCents, paid, paidDate, paidMethod)
  VALUES (?, ?, ?, 50000, 1, ?, 'link')`).run(stay, number, dayAt(30), dayAt(-2)).lastInsertRowid);
const settle = (stay, parts) => Number(db.prepare("INSERT INTO payment_settlements (reservationId, targetKind, targetKey, paidDate, dueCents, parts) VALUES (?, 'bucket', 'balance', ?, 50000, ?)")
  .run(stay, dayAt(-2), JSON.stringify(parts)).lastInsertRowid);

for (const [type, ledgerKey] of [['installment-deposit', 'installment-1'], ['full', 'balance']]) {
  test(`qonto-online-payouts rule 11 — a « ${type} » link paid on a quote is joined to the credit of the stay it became`, async () => {
    const quote = addReservation({ kind: 'devis' });
    const stay = addReservation({});
    const link = paidLink({ reservationId: quote, type });
    reconcile('t-quote', stay, ledgerKey);
    assert.deepEqual(attachments.creditsOf(link), [], 'a quote not converted has no stay to read');
    db.prepare('UPDATE reservations SET convertedReservationId = ? WHERE id = ?').run(stay, quote);
    assert.equal((await attachments.joinPending()).attached, 1);
    assert.deepEqual(uploads, ['t-quote']);
  });
}

test('qonto-online-payouts rule 11 — the link of a later installment is joined to the credit of its number', () => {
  const stay = addReservation({});
  addInstallment(stay, 1);
  const link = paidLink({ reservationId: stay, type: 'installment', installmentId: addInstallment(stay, 2) });
  reconcile('t-1', stay, 'installment-1');
  reconcile('t-2', stay, 'installment-2');
  assert.deepEqual(attachments.creditsOf(link).map((c) => c.transactionId), ['t-2']);
});

test('stay-invoices rule 11 — a cheque and a second transfer, reconciled under their settlement, are the credits of the row they paid', async () => {
  const stay = addReservation({});
  const cheque = settle(stay, [{ kind: 'balance', key: 'balance', amountCents: 50000 }]);
  const transfer = settle(stay, [{ kind: 'balance', key: 'balance', amountCents: 50000 }]);
  const other = settle(stay, [{ kind: 'complement', key: 'complement', amountCents: 50000 }]);
  const planned = settle(stay, [{ kind: 'installment', key: addInstallment(stay, 2), amountCents: 50000 }]);
  const note = settle(stay, [{ kind: 'note', key: 'n7', amountCents: 50000 }]);
  reconcile('t-cheque', stay, `settlement-${cheque}-cheque`);
  reconcile('t-transfer', stay, `settlement-${transfer}`);
  reconcile('t-other', stay, `settlement-${other}`);
  reconcile('t-plan', stay, `settlement-${planned}-cheque`);
  reconcile('t-note', stay, `settlement-${note}`);
  const joined = async (ledgerKeys) => { uploads.length = 0; await attachments.attachToLedger({ invoiceId: `inv-${ledgerKeys}`, reservationId: stay, ledgerKeys }); return uploads.slice().sort(); };
  assert.deepEqual(await joined(['balance']), ['t-cheque', 't-transfer']);
  assert.deepEqual(await joined(['installment-2']), ['t-plan']);
  assert.deepEqual(await joined(['note-n7']), ['t-note']);
});

test('stay-invoices rule 11 — the second credit of a payment, reconciled after the first was joined, is joined too; one given up is not tried for ever', async () => {
  const stay = addReservation({});
  const id = settle(stay, [{ kind: 'balance', key: 'balance', amountCents: 50000 }]);
  const join = () => attachments.attachToLedger({ invoiceId: 'inv-9', reservationId: stay, ledgerKeys: ['balance'] });
  reconcile('t-first', stay, `settlement-${id}`);
  await join();
  reconcile('t-later', stay, `settlement-${id}-cheque`);
  await join();
  await join();
  assert.deepEqual(uploads, ['t-first', 't-later']);
  db.prepare("UPDATE sale_invoice_attachments SET state = 'failed' WHERE transactionId = 't-later'").run();
  await join();
  assert.equal(uploads.length, 2);
});
