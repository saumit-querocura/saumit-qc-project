# Turning on password-reset email and the call relay

Both are free and need no payment card. Do these once the cloud server is running. On AWS, each setting is a SecureString parameter named `/agram/secrets/NAME` in Systems Manager → Parameter Store, applied when Agram restarts (see `deploy/aws/README.md` §4).

## 1. Password-reset emails with Brevo (free: 300 emails a day, no card)

### A. In Brevo (about 15 minutes)
1. Go to **brevo.com → Sign up free**, then confirm your email address.
2. **Authenticate your domain**, so emails don't land in spam. Go to **Settings → Senders, domains & IPs → Domains → Add a domain**, enter `querocura.com`, and choose to add the records yourself. Brevo shows 3–4 DNS records (a `brevo-code` TXT, DKIM records, and a DMARC TXT). Add each one at the company that manages querocura.com's DNS, exactly as shown, then click **Authenticate this email domain** in Brevo. It can take from a few minutes to a few hours.
3. **Add the sender**: **Senders → Add a sender** with name `Agram` and email `no-reply@querocura.com`. That address doesn't need a real mailbox once the domain is authenticated.
4. **Get the SMTP details**: **Settings → SMTP & API → SMTP tab**. Note the **Login** (it looks like `8a1b2c001@smtp-brevo.com`), then click **Generate a new SMTP key**, name it `Agram`, and **copy the key now**, because Brevo only shows it once.

### B. On the AWS server
Create the same values in Parameter Store as `/agram/secrets/QC_SMTP_HOST`, `/agram/secrets/QC_SMTP_PORT`, `/agram/secrets/QC_SMTP_USER`, `/agram/secrets/QC_SMTP_PASS` and `/agram/secrets/QC_MAIL_FROM` (each a SecureString). `QC_PUBLIC_URL` is already set to the server's address. Then restart Agram (`deploy/aws/README.md` §4).

Keep the SMTP key private, like a password. If it ever leaks, delete it in Brevo (SMTP & API → SMTP) and generate a new one.

## 2. Call relay (TURN)

Most calls connect directly. A relay lets the rest connect too: strict office firewalls, some mobile networks, hotel Wi-Fi. You can set up **more than one relay**. Each person's app gets all of them and uses whichever answers, so if one provider has a bad day, calls still connect.

Agram makes a **separate short-lived login for each person** (12 hours by default; change it with `QC_TURN_TTL` in seconds). A login copied out of the app stops working by itself. Your provider keys stay on the server and are never sent to the app.

### Option A: Cloudflare (recommended)

Cloudflare's relay includes **1,000 GB a month free** and has relay locations in Mumbai, Delhi, Chennai, Bengaluru, Hyderabad and Kolkata, reaching people through UDP, TCP and TLS on port 443. There's no server to run. With Cloudflare as the relay, Agram shares 800 GB of it a month (80% of the free amount) as **daily voice and video call time** per person, so it stays inside the free amount.

1. Sign in at **dash.cloudflare.com** (the same account as your domain) → **Realtime** → **TURN Server** (in some accounts it's under **Calls**) → **Create**, name it `Agram`.
2. Cloudflare shows a **Turn Token ID** and an **API Token**. Copy both into your password manager now: the API token is shown only once.
3. In AWS Parameter Store, create `/agram/secrets/QC_CF_TURN_KEY_ID` and `/agram/secrets/QC_CF_TURN_TOKEN` (SecureString), then restart Agram (`/usr/local/bin/agram-run`).
4. Open **Settings → Calls**: it shows a **Cloudflare** tag and your call time today. Press **Test the relay from this network**.

### Option B: Agram's own relay on Oracle Cloud "Always Free"

10 TB a month free, but Oracle's free servers in Mumbai are often unavailable ("Out of host capacity"). Steps: [`deploy/oracle/README.md`](../deploy/oracle/README.md). With it, Agram shares 8 TB a month.

### Option C: Metered (free plan)

1. Go to **metered.ca → TURN Server → Sign up** and choose the free plan.
2. Open **Developers → API key** and copy it. Also note your app's address, shown at the top (like `yourapp.metered.live`).
3. Set:
   On AWS: Parameter Store, `/agram/secrets/QC_METERED_DOMAIN` (for example `yourapp.metered.live`) and `/agram/secrets/QC_METERED_KEY` (SecureString), then restart Agram.

Any other TURN service with a fixed username and password also works: `QC_TURN_URL`, `QC_TURN_USER` and `QC_TURN_PASS`.

### Both together

Set Cloudflare and Metered (or your own coturn). Agram then uses both. **Settings → Calls** shows each provider and warns if one stops answering, and so does `/api/ops/status` (`call_relays`). A provider that fails is left alone for a short time, then tried again.

### Privacy option: always use the relay

In **Settings → Calls**, an admin can turn on **Always send calls through the relay**. Nobody in a call can then see anyone else's internet address, which can reveal their area or office. Calls may take a moment longer to start, and all call traffic counts against the relay allowance.

### Check it

Press **Test the relay from this network** in Settings → Calls. It tries each way of reaching the relay (UDP, TCP, TLS on port 443) and shows which work from where you are. Then call someone on a different network, such as a phone on mobile data. The call should connect within a few seconds. In the call, the connection badge shows **via relay** when the relay is carrying it.
