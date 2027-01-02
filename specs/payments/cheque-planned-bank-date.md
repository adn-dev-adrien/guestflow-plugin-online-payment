# Cheques — a planned bank date, booked on the day the bank credits them

| Field | Value |
|---|---|
| **Status** | Implemented (2026-12-24) |
| **Split with** | `guestFlow`: rules 1-10, 16-26, 28-31 |
| **Branch** | `claude/eloquent-faraday-b9evsp` |
| **Created** | 2026-12-24 |
| **Author** | Adrien |
| **Related PR** | (link once opened) |
| **Summary page** | [docs/specs/2026-12-24-cheque-planned-bank-date.html](https://github.com/adn-dev-adrien/guestFlow/blob/master/docs/specs/2026-12-24-cheque-planned-bank-date.html) — interactive mock and the decisions |

---

## 1. Context

A cheque is handed over one day and reaches the bank account another day, sometimes weeks later. GuestFlow holds a
single date per payment, the day it is received, and most of the time does not even know the payment was a cheque:

- The ordinary gesture is one button, « CB / Chèque », on the fiche (`client/src/components/reservation/FinanceSection.jsx`,
  `client/src/components/reservation/MidStayNoteDialog.jsx`) and in the SAS (`client/src/components/sas/SasSettlementButtons.jsx`).
  It stores no method. A cheque is told apart only in « Plusieurs moyens » (`payment_tenders.method = 'cheque'`) and on an
  installment (`paidMethod = 'cheque'`).
- The sales journal already dates a **reconciled** entry on its bank credit day
  ([journal-on-bank-credit-day.md](https://github.com/adn-dev-adrien/guestFlow/blob/master/specs/accounting/journal-on-bank-credit-day.md) rule 1). An unreconciled cheque, however, is
  booked on the day it was received (its rule 5, last sentence), then moves once the credit is matched.
- The reconciliation expects a cheque on the day it was received, and calls it « Saisi, rien sur le compte » 7 days later
  ([qonto-bank-reconciliation.md](../accounting/qonto-bank-reconciliation.md) rule 19), even when the operator agreed to deposit it later.

**Decisions (Adrien, 2026-12-24; D4-D6 on the summary page):**

- D1 — The operator types only the **planned** bank date. The **actual** date comes from the bank reconciliation, never typed.
- D2 — The accounting entry of a cheque appears **on its bank reconciliation date**.
- D3 — « CB » and « Chèque » become **two separate choices everywhere**: fiche, arrival, departure, « Plusieurs moyens », installments.
- D4 — In the Suivi financier, a cheque not yet credited counts in « Reste à encaisser », on its planned date.
- D5 — The home page reminds of the « Chèques à déposer » from their planned date.
- D6 — The sales made outside a stay (bath session, counter sale) are included in this version.

## 2. Goal

When a guest pays by cheque, the operator records it with the date they plan to have it cashed; the books show it on the
day the bank actually credits it.

## 3. Functional rules

### 3.3 Bank reconciliation

11. The cheque line of a payment is **a receipt of its own** (`settlement-<id>-cheque`, « Chèque »), expected on its planned date. The card
    and transfer lines of the same payment keep their own receipt: the cheque is credited apart from them.
12. The proposals look for its credit around the **planned** date, in the existing window (±30 days). Only a credit the bank calls a cheque
    is ever confirmed alone: a transfer naming the stay may pay something else of the same amount, so it waits for a click.
13. A cheque not credited is « Attendu le 15/01 » until its planned date + 7 days, then « Saisi, rien sur le compte ».
14. A cheque received in one month and credited in another is « Rapproché », never « Date à corriger »: the gap is normal.
15. Confirming writes no date on the payment: the actual date is **read** from the credit. No screen lets it be typed.

### 3.7 Sales outside a stay (D6)
27. The reconciliation now expects that cheque: one receipt per payment, `sale:standalone:<saleId>:cheque-<paymentId>`, with rules 12-15.
    Its confirmation writes the bank proof only. The payment's badge reads « À rapprocher », then « Rapproché ».
## 4. Architecture

### 4.1 Server side (`server/src/`)

| Layer | File | T/C | Responsibility |
|---|---|---|---|
| plugin | `server/src/plugins/online-payment/reconciliation/receiptsExportReader.js` | T | Breakdown of a sale's cheque receipt. |
| plugin | `server/src/plugins/online-payment/reconciliation/autoConfirm.js` | T | Rule 12: never a cheque on a transfer. |
| plugin | `server/src/plugins/online-payment/reconciliation/expectedReceipts.js` | T | The cheque's own receipt (rule 11). |
| plugin | `server/src/plugins/online-payment/reconciliation/receiptStates.js` | T | Rules 13-14. |
| plugin | `server/src/plugins/online-payment/reconciliation/salesExportReader.js` | T | Publishes the cheque's key to the sales connector. |

## 5. Data model

See the other half.

## 6. UI / UX

See the other half.

## 7. Test plan

See the other half.

## 8. Out of scope

See the other half.

## 9. Open questions

See the other half.
