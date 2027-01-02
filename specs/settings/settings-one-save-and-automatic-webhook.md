# One Save in Réglages, and a webhook nobody registers

| Field | Value |
|---|---|
| **Status** | Implemented |
| **Split with** | `guestFlow`: rules 1-11, 14-17 |
| **Branch** | `feature/settings-one-save-fewer-knobs` |
| **Created** | 2026-09-16 |
| **Author** | Adrien |
| **Related PR** | (link once opened) |

---

## 1. Context

Réglages grew card by card, and every card that needed to write something grew its own « Enregistrer »
button next to the one the page already has in its action bar. On `/parametres` the « Assurance
annulation (Neat) » card carries **three** of them — credentials, selection, mapping
([`SettingsNeatSection.jsx`](../client/src/components/SettingsNeatSection.jsx)) — while
[`PageActionBar`](../client/src/components/PageActionBar.js) shows a fourth at the top of the same
screen that saves everything else. Nothing tells the operator which button owns which field, and
CLAUDE.md §7 has said since the beginning that the bar is *the* place for page-level actions.

The same page asks for values it could work out on its own. The SMTP card asks for a port **and** for a
security mode, when the two are the same answer twice: 587 goes with STARTTLS, 465 with implicit TLS.

Réglages → Paiements has the reverse problem: one connection spread over two cards. « Application
Qonto » holds the credentials, its own Save and its own test button; « Connexion bancaire (Qonto) »
holds a badge, four summary lines and two more buttons — one of which, « Enregistrer le webhook », is a
manual step for something the code can do by itself. That button exists because the webhook subscription
was set up by hand during the production switch of 2026-09-15: the operator invented a secret, pasted it
into a field, clicked the button, and Qonto has been delivering payment events ever since. None of that
has to be an operator's job, and the secret should never have been on screen at all — it was displayed in
clear while being typed, which is why the switch had to pause for it.

That same switch surfaced one more defect. Once the production credentials were saved, the authorisation
was granted at Qonto and the browser came back to Réglages → Paiements — and the page announced a
connection failure. The connection was fine. `qontoCallback` stores the tokens and redirects without
ever calling Qonto again, so the page still showed the state recorded *before* the repair; pressing
« Tester la connexion » turned everything green without changing a single setting. GuestFlow had the
answer and did not go and get it.

Finally, the reconciliation poll still ticks every 15 minutes
([`scheduledTasks.js`](https://github.com/adn-dev-adrien/guestFlow/blob/master/server/src/scheduledTasks.js)), a cadence chosen when the webhook did not
exist yet. Since `specs/site/public-online-payment.md` §3bis the webhook is the primary signal and the guest's
own success page triggers an on-demand check, so the cron is a safety net running 96 times a day for
something that has to catch an outage, not a payment.

## 2. Goal

Réglages asks for less, saves in one place, and sets up the Qonto webhook by itself — so that connecting
GuestFlow to Qonto never again requires inventing a secret, pressing a registration button, or guessing
which « Enregistrer » writes which field.

---

## 3. Functional rules

12. Réglages → Paiements shows a single « Connexion bancaire » card, in this order: the redirect URI to
    declare at Qonto, the credentials, the date of the last verification, then the actions. The Qonto
    hosts GuestFlow calls, the mode, the credentials-present line and the provider line are not shown:
    the diagnosis already names whichever of them is the problem.
13. The card offers exactly two actions, side by side: « Connexion » then « Test ». Both are
    unavailable while the page holds an unsaved change, and hovering one says to save first.
## 4. Architecture

### 4.1 Server side (`server/src/`)

| Layer | File | T/C | Responsibility in this change |
|---|---|---|---|
| `server/src/domains/payments/utils/` | `server/src/plugins/online-payment/paymentPollSchedule.js` | C | `resolvePaymentPollTickMs(env)` — the tick of `payment-polling-fair-use` rule 11 |

### 4.2 Client side (`client/src/`)

| Layer | File | T/C | Responsibility in this change |
|---|---|---|---|
| `client/src/pages/` | `client/src/plugins/online-payment/PaymentsSettingsPage.jsx` | T | Owns the credentials draft; bar Save writes credentials + timings; drops the old status card and the webhook action |
| `client/src/components/` | `client/src/plugins/online-payment/QontoConnectionCard.jsx` | C | Renamed from `QontoApplicationCard.jsx`: the single « Connexion bancaire » card of rules 12–13 |

## 5. Data model

See the other half.

## 6. UI / UX

See the other half.

## 7. Test plan

### Server unit tests

- [x] `plugins/online-payment/tests/qonto-consent-resubscribes.unit.test.js` — rules 8, 10 (readings of 2026-11-05)
- [x] `plugins/online-payment/tests/qonto-webhook-failure-stays.unit.test.js` — rule 15 (audit R24 E24-2)
  - switch then consent: one create on the new account, then free; same account: adopted, no create
  - a list refused at the consent leaves the record empty and the next check heals it; a refused consent keeps it
  - two checks at once share one list and one create; a check in flight cannot write over a fresh consent

### Client unit tests

- [x] `plugins/online-payment/tests/qonto-advice-reachable.unit.test.js` — rule 16 (audit R25, 5)
  - the `public_url_missing` action names Paramètres → Système and « Test »; no Qonto message names
    « Envoi d’emails » or « Paramètres » alone; the check's stored failure names the page
  - provider pending: « Test » runs the check once the address is set, the badge then reads `provider_not_connected`
  - a « Test » whose Qonto call failed runs no check

## 8. Out of scope

See the other half.

## 9. Open questions

See the other half.
