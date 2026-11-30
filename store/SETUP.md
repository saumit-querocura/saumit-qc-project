# Turning on password-reset email and the call relay

Both are free and need no payment card. Do these once the cloud server is running. On Fly.io, settings are saved with `fly secrets set NAME=value` and applied automatically.

## 1. Password-reset emails with Brevo (free: 300 emails a day)

1. Go to **brevo.com → Sign up free**. Use a work email; no card is needed.
2. Verify your email, then open **Senders, domains & IPs → Senders → Add a sender**. Use the address mails should come from (for example `no-reply@yourcompany.com`) and confirm it from the email Brevo sends. Verifying your domain (**Domains → Add a domain**, adding the DNS records it shows) stops reset emails from landing in spam.
3. Open **SMTP & API → SMTP**. Note the **SMTP server** (`smtp-relay.brevo.com`), the **port** (`587`), the **login**, and click **Generate a new SMTP key**. Copy it.
4. On the server, set:
   ```
   fly secrets set QC_SMTP_URL="smtp://LOGIN:SMTP_KEY@smtp-relay.brevo.com:587" \
                   QC_MAIL_FROM="X-factor <no-reply@yourcompany.com>" \
                   QC_PUBLIC_URL="https://your-cloud-address"
   ```
   Replace `LOGIN` and `SMTP_KEY`. If either contains `@` or `:`, write those characters as `%40` and `%3A`.
5. Test it: on the sign-in screen click **Forgot password?**, enter your email, and the link should arrive within a minute.

Any other SMTP service works the same way (Gmail with an app password: `smtps://you%40gmail.com:APP_PASSWORD@smtp.gmail.com:465`).

## 2. Call relay (TURN) with Metered (free plan)

Most calls connect directly. A relay lets the rest (strict office firewalls, some mobile networks) connect too.

1. Go to **metered.ca → TURN Server → Sign up** and choose the free plan.
2. In the dashboard, open **TURN Server → Credentials** (or "Add credential"). Metered shows a list of servers and a **username** and **password**.
3. Set (use the addresses Metered shows; this is the usual set):
   ```
   fly secrets set QC_TURN_URL="turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:80?transport=tcp,turn:global.relay.metered.ca:443,turns:global.relay.metered.ca:443?transport=tcp" \
                   QC_TURN_USER="USERNAME" QC_TURN_PASS="PASSWORD"
   ```
4. Test it: call someone who is on a different network, such as a phone on mobile data. The call should connect within a few seconds.

You can watch relay usage in the Metered dashboard. Check its current free allowance there; only the few calls that can't connect directly use it.
