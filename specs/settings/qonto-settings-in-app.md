# Configure and repair Qonto from the interface

| Field | Value |
|---|---|
| **Status** | Implemented |
| **Split with** | `guestFlow`: rules 2-5, 8-14, 17, 15, 18, 19, 21 |
| **Branch** | `feature/qonto-settings-in-app` |
| **Created** | 2026-09-07 |
| **Author** | Adrien |
| **Related PR** | (link once opened) |

---

## 1. Context

On 2026-09-06 the public booking tunnel was exercised end to end on production. The booking request
was created correctly, then « Payer en ligne » failed with `QONTO_API_ERROR`. The visitor saw a
generic error; the operator saw nothing at all. The real cause was only in the PM2 log:

```
[qonto] token refresh HTTP 401: {"error":"invalid_client","error_description":"Client authentication failed…"}
```

Qonto had regenerated the OAuth application secret when its developer portal was reworked. The
repair took an hour and needed, in order: an SSH session on the production VM, a `grep` in
`data/.env.local`, a hand-written `curl` against the OAuth endpoint to tell `invalid_client` from
`invalid_grant`, an `md5sum` comparison because the secret cannot be read from the interface, a
manual edit of `.env.local`, and a `pm2 restart`. None of it was possible from GuestFlow.

Three separate defects made that necessary:

- **The credentials live only in `server/.env.local`** (`qontoClient.js` reads `process.env`), so
  rotating a secret is a file edit plus a restart — `specs/payments/online-payments-qonto.md` §4.1 always
  assumed the operator has a shell.
- **The interface lied.** Réglages → Paiements showed « Connecté ✓ » and « Identifiants : Configurés »
  while every single call to Qonto had been failing for weeks. `qontoStatus` reports whether a
  refresh token *exists*, never whether it *works*.
- **Nothing surfaced the failure.** The error was swallowed into a generic message for the visitor
  and a line in a log file nobody reads. Between the last working payment link (2026-08-19) and the
  test (2026-09-06) the payment tunnel was dead and silent.

## 2. Goal

An operator can set up, diagnose and repair the Qonto connection using only two interfaces — GuestFlow
and Qonto — and GuestFlow tells the truth about the state of that connection, including how to fix it
when it is broken.

## 3. Functional rules

1. The Qonto application settings — environment, client id, client secret, sandbox staging token —
   are entered in Réglages → Paiements and stored in `app_settings`. A saved value takes effect on the
   next call to Qonto, with no file to edit and no restart.
   _(Amended 2026-09-16: the **webhook secret** was in this list. It is no longer entered or shown —
   the server generates it and subscribes Qonto by itself; see
   `specs/settings/settings-one-save-and-automatic-webhook.md` rules 6, 9.)_
6. The redirect URI to declare in the Qonto portal is displayed, ready to copy.
7. The public site origin — the address the payer returns to after paying — is entered in the same
   place, because a payment tunnel whose return URL is missing is as broken as one whose secret is.
16. Reading and writing these settings requires an authenticated operator, like every other
    `/api/payments/**` route.
20. **A failed load says so (audit R3, 2026-10-29).** When `GET /api/payments/settings` fails, the page
    shows an `ErrorAlert` (« Impossible de charger les paramètres de paiement. ») with « Réessayer »
    instead of an endless spinner. « Réessayer » asks for the settings again, without reloading the page.
## 4. Architecture

### 4.2 Client side (`client/src/`)

| Layer | File | T/C | Responsibility in this change |
|---|---|---|---|
| `client/src/pages/` | `client/src/plugins/online-payment/PaymentsSettingsPage.jsx` | T | Hosts the new card, renders the honest badge and the last-failure alert, wires save/test |

## 5. Data model

See the other half.

## 6. UI / UX

See the other half.

## 7. Test plan

### Server unit tests

- [x] `plugins/online-payment/tests/qonto-env-base-wins.unit.test.js` — rule 5, reading of 2026-11-05 (11 tests)
- [x] `plugins/online-payment/tests/qonto-refresh-overtaken.unit.test.js` — rule 19 (6 tests)
- [x] `plugins/online-payment/tests/qonto-webhook-failure-stays.unit.test.js` — rule 13 reading, rule 21 (6 tests, with
      specs/settings/settings-one-save-and-automatic-webhook.md rule 15); client `PaymentsSettingsPage.failure-origin.test.jsx` (2)

## 8. Out of scope

See the other half.

## 9. Open questions

See the other half.
