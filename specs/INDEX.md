# Specs — index

The specs of what this repository does: the spec answers *why*, the code answers *what*. Paths and method are those of
GuestFlow ([specs/README.md](https://github.com/adn-dev-adrien/guestFlow/blob/master/specs/README.md)); a spec cited but absent here is one of GuestFlow.
Paths `server/src/plugins/…` and `client/src/plugins/…` are where GuestFlow lays this repository.

## accounting

- `qonto-bank-reconciliation` — per reservation, whether each expected or recorded payment reached the Qonto account, with amount and date, and a short list of gaps. Code: `server/src/plugins/online-payment/reconciliation/reconciliationModel.js`, `client/src/plugins/online-payment/ReconciliationPage.jsx`.
- `qonto-online-payouts` — payment links acquired by Qonto since 2026-10-27: one whole receipt the next day, the « Paiements en ligne » credit matched, sale invoices joined to it; « Voir la facture » (CSP) and « Ouvrir dans Qonto » (real invoice address). Code: `server/src/plugins/online-payment/reconciliation/qontoAcquiring.js`, `server/src/plugins/online-payment/reconciliation/matcher.js`, `server/src/plugins/online-payment/invoiceIssuer.js`.
- `reconciliation-link-any-fiche` — from an unmatched credit, find any fiche (finished stay, out of period, row already perçue) and link it; a Mollie credit makes its reserve expected on that row. Code: `server/src/plugins/online-payment/reconciliation/fichesSearch.js`, `client/src/plugins/online-payment/LinkTransactionDialog.jsx`.
- `reconciliation-row-opens-fiche` — every row of the Rapprochement list opens its fiche (stay, passage, gift voucher) and shows its number; a sale paid by payment link is expected once, by its link, never again as an on-site card split. Code: `server/src/plugins/online-payment/reconciliation/mollieCardSources.js`, `server/src/plugins/online-payment/reconciliation/expectedReceipts.js`, `client/src/plugins/online-payment/ReconciliationPage.jsx`.
- `reconciliation-assisted-matching` — certain matches self-confirm, others confirmed in batch or picked from candidates (one or several transfers, groups of stays); platform penalties declared once. Code: `server/src/plugins/online-payment/reconciliation/autoConfirm.js`, `server/src/plugins/online-payment/reconciliation/matcher.js`.
- `mollie-settlement-receipts` — every Mollie credit on Qonto gets an automatic PDF statement built from Mollie's data, one line per payment or released reserve. Code: `server/src/plugins/online-payment/reconciliation/mollieStatementsModel.js`, `server/src/plugins/online-payment/reconciliation/mollieStatementPdf.js`.
- `online-sale-invoices` — a bath session paid online and every gift voucher sold get their Qonto invoice without a click, joined to each bank credit that carries the money (the 80 % Mollie credit, the 20 % reserve release), with « Voir / Ouvrir dans Qonto / Envoyer par mail ». Code: `server/src/plugins/online-payment/reconciliation/saleInvoiceAttachments.js`, `server/src/plugins/hourly-resources/invoicing.js`, `server/src/plugins/gift-vouchers/invoicing.js`, `client/src/components/InvoiceAttachmentBlock.jsx`.

## payments

- `mollie-rolling-reserve-and-incoming-payments` — Mollie card payments, rolling reserve, settlements and statement reconciliation with the bank. Code: `server/src/plugins/online-payment/reconciliation/mollieSettlements.js`, `server/src/plugins/online-payment/mollieClient.js`.
- `cheque-planned-bank-date` — « CB » and « Chèque » recorded apart; a cheque carries a planned bank date, its actual date comes from the reconciliation, and it is booked only on the day of its bank credit; an optional cheque number rides beside it (amended 2026-12-25). Code: `server/src/domains/pricing/utils/paymentTenders.js`, `server/src/domains/finance/models/bankCreditDays.js`, `server/src/plugins/online-payment/reconciliation/expectedReceipts.js`.

## sas

- `sas-card-opens-tap-to-pay` — « CB » shows the amount and opens Qonto's Tap to Pay on the connected organization; the slot `sas.card` a plugin fills to collect a card payment. Code: plugins `sas` (slot) and `online-payment` (Tap to Pay).

## settings

- `qonto-settings-in-app` — set up, diagnose and repair the Qonto connection from GuestFlow, with honest health state and fix hints. Code: `server/src/domains/payments/utils/qonto/qontoSettingsController.js`, `server/src/domains/payments/utils/qonto/qontoHealth.js`, `client/src/plugins/online-payment/QontoConnectionCard.jsx`.
- `settings-one-save-and-automatic-webhook` — one Save per Réglages page; Qonto webhook registered automatically, no secret to invent. Code: `client/src/plugins/online-payment/PaymentsSettingsPage.jsx`, `server/src/domains/payments/utils/qonto/qontoWebhookRegistrar.js`.
