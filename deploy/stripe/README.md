# Setting up Stripe payments for TAM Elite

Members pay for their card (choose, upgrade, renew) in the app or on the web with Stripe. This guide covers everything done **outside the code**: the Stripe account, the keys, the webhook, and going live.

```
Member taps "Pay"  ->  Stripe's payment page  ->  pays (card / Apple Pay / Google Pay)
                                                     |
Stripe -- "payment succeeded" (webhook) -->  Mobile API  ->  the membership starts
```

Three parts, in order:

| Part | When | Where |
| --- | --- | --- |
| 1. Account and test keys | Now | Stripe website (any device) + this computer's settings file |
| 2. Webhook for local testing | After the payment endpoints are built | The development computer (Stripe CLI) |
| 3. Going live | At the very end | Stripe website + the server |

## Before you start: can the business use Stripe?

Stripe opens accounts only for businesses registered in its supported countries. Check **https://stripe.com/global** for the country where the company is registered.

- **Supported** (e.g. the UAE): continue with this guide. Stripe can charge in Qatari riyals (QAR).
- **Not supported** (e.g. a Qatar-only company): stop here. A gateway that works in Qatar is needed instead (e.g. Tap Payments, SkipCash, Dibsy, Checkout.com, QPay / QNB); the code side is almost the same.

## The settings (names used in the code)

| Setting | Example | Secret? | Where it comes from |
| --- | --- | --- | --- |
| `STRIPE_PUBLISHABLE_KEY` | `pk_test_…` / `pk_live_…` | No (safe to show) | Stripe → Developers → API keys |
| `STRIPE_SECRET_KEY` | `sk_test_…` / `sk_live_…` | **Yes** | Stripe → Developers → API keys |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | **Yes** | Part 2 (Stripe CLI) or Part 3 (Webhooks page) |
| `PAYMENTS_ENABLED` | `true` / `false` | No | Set `true` once payments work; until then paid requests are refused |

They go in the **Mobile API's** settings file only:

- this computer: `mobile-api\.env.local`
- the server: `mobile-api/.env.production`

Both files are excluded from git: keys in them are never committed or pushed.

## Part 1: Account and test keys

**1. Create the account.** Go to **https://dashboard.stripe.com/register**, sign up with the business email, and choose the country where the company is registered. Business verification can wait: test mode works straight away. (Any device: computer or phone.)

**2. Switch to test mode.** Turn on **Test mode** (or "Sandbox") at the top right of the Stripe dashboard. Pages show a "Test mode" banner.

**3. Copy the test keys.** Go to **Developers → API keys** (https://dashboard.stripe.com/test/apikeys):

- **Publishable key** `pk_test_…`: shown in full.
- **Secret key** `sk_test_…`: click **Reveal test key**.

Move them to the development computer privately (a password manager, or a note you delete afterwards), not by WhatsApp or email.

**4. Add them to the settings file** on the development computer (PowerShell):

```powershell
cd C:\Users\Dell\dev\tamelite\tamelite
notepad mobile-api\.env.local
```

Add at the end (your keys after `=`, no quotes, no spaces), save and close:

```
STRIPE_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxxxxxx
STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET=
```

`STRIPE_WEBHOOK_SECRET` stays empty until Part 2. The Mobile API's dev server picks the change up by itself ("Reload env").

## Part 2: Webhook for local testing

The webhook is how Stripe tells the server "this payment succeeded", so the membership starts even if the member closed the app. Stripe can't reach `localhost`, so the **Stripe CLI** forwards its messages to the development computer. Do this part **on the development computer** (where the Mobile API runs on port 4100), after the payment endpoints are built.

**5. Install the Stripe CLI** (PowerShell):

```powershell
winget install Stripe.StripeCli
```

If `winget` can't find it: download the Windows `.zip` from https://github.com/stripe/stripe-cli/releases/latest, unzip it, and run `stripe.exe` from that folder.

**6. Sign the CLI in**, one of:

- `stripe login`: it prints a link and a pairing code. Open the link on **any** device where you're signed in to Stripe (a phone is fine), check the code matches, press **Allow**.
- `stripe login --api-key sk_test_xxxxxxxx`: uses the test secret key; no browser needed.

**7. Start forwarding** and keep this window open while testing:

```powershell
stripe listen --forward-to localhost:4100/api/v1/payments/stripe/webhook
```

It prints `Ready! Your webhook signing secret is whsec_…`. Put that value after `STRIPE_WEBHOOK_SECRET=` in `mobile-api\.env.local`. Each payment message then shows in this window as it arrives.

**8. Test with Stripe's test cards** (any future expiry date, any 3-digit CVC, any name):

| Card number | Result |
| --- | --- |
| `4242 4242 4242 4242` | Pays |
| `4000 0025 0000 3155` | Asks for 3-D Secure, then pays |
| `4000 0000 0000 9995` | Declined (insufficient funds) |

No real money moves in test mode.

## Part 3: Going live

**9. Finish the account in Stripe**: company verification, the bank account for payouts, and **Settings → Public details**: business name, support email, and the **statement name** members see on their bank statement (e.g. `TAMELITE`, up to 22 characters). Under **Settings → Branding**: logo and brand colour for the payment page. Under **Settings → Customer emails**: turn on receipts for successful payments.

**10. Copy the live keys.** Turn **Test mode off**, then **Developers → API keys**: `pk_live_…` and `sk_live_…`.

**11. Register the live webhook.** **Developers → Webhooks → Add endpoint**:

- **URL:** `https://<mobile-api domain>/api/v1/payments/stripe/webhook`
- **Events:**
  - `checkout.session.completed`
  - `checkout.session.async_payment_succeeded`
  - `checkout.session.async_payment_failed`
  - `checkout.session.expired`
  - `charge.refunded`

After saving, click **Reveal** under **Signing secret** for its `whsec_…` (this is a different secret from the CLI's in Part 2).

**12. Put the live values on the server** (PowerShell):

```powershell
ssh root@<vps-ip>
```

then on the server:

```bash
su - tamelite
cd ~/tamelite
nano mobile-api/.env.production
```

Add the live values and switch payments on:

```
STRIPE_PUBLISHABLE_KEY=pk_live_xxxxxxxxxxxxxxxx
STRIPE_SECRET_KEY=sk_live_xxxxxxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxx
PAYMENTS_ENABLED=true
```

Save (Ctrl+O, Enter, Ctrl+X) and restart: `pm2 reload all`.

**13. Make one real payment** with a real card for the cheapest plan, check the membership started and the payment shows in the dashboard (Payments) and in Stripe, then refund it from the dashboard.

## Keeping the keys safe

- Never put `sk_…` or `whsec_…` in chat, email, screenshots or code. Only `pk_…` is safe to show.
- Test keys (`_test_`) and live keys (`_live_`) never mix: test keys on the development computer, live keys only on the server.
- A secret key leaked? **Developers → API keys → Roll key** in Stripe: the old one stops working at once. Put the new one on the server and restart.
- A webhook secret leaked? **Developers → Webhooks → (the endpoint) → Roll secret**, then the same.

## When something doesn't work

| What you see | Likely cause |
| --- | --- |
| Paid requests answer `PAYMENT_UNAVAILABLE` | `PAYMENTS_ENABLED` isn't `true`, or the Mobile API wasn't restarted |
| The payment page doesn't open | `STRIPE_SECRET_KEY` missing or mistyped (no spaces or quotes) |
| Paid in Stripe, but the membership didn't start | The webhook: locally, is `stripe listen` running? Live: is the endpoint URL right, and does `STRIPE_WEBHOOK_SECRET` match **that** endpoint's secret? Stripe → Developers → Webhooks shows each delivery and its answer |
| Stripe shows webhook answers `400` | The webhook secret doesn't match (e.g. the CLI's secret used on the server) |
| Real cards declined in live mode | The Stripe account isn't fully verified yet (step 9) |
