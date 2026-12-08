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

Cloudflare has relay locations in many Indian cities, including Mumbai, Delhi, Chennai, Bengaluru, Hyderabad and Kolkata, and it reaches people through UDP, TCP and TLS on port 443.

1. Sign in at **dash.cloudflare.com**. You can use the same account as your domain.
2. Open **Realtime → TURN Server** (in some accounts it's under **Calls**), then **Create**. Name it `Agram`.
3. Cloudflare shows a **Turn Token ID** and an **API Token**. Copy both now: the API token is shown only once.
4. Set them on the server, never in the app or in chat: in AWS Parameter Store, create `/agram/secrets/QC_CF_TURN_KEY_ID` and `/agram/secrets/QC_CF_TURN_TOKEN` (SecureString), then restart Agram.
5. Open **Settings → Calls**. You should see a **Cloudflare** tag. Press **Test the relay from this network**.

Cloudflare includes a free monthly allowance of relayed data, then charges per GB. Check the current figures on the TURN page in the dashboard. Only the calls that can't connect directly use it. If your account asks for a card before you can create a TURN key, use Option C instead.

### Option B: your own relay on Oracle Cloud "Always Free" (recommended for heavy use)

A permanently free server in Mumbai or Hyderabad with about 10 TB of outgoing traffic a month. Sign-up needs a card for identity checking only; Always Free resources are not charged. Full steps: [`scripts/relay/ORACLE.md`](../scripts/relay/ORACLE.md). Summary:

1. Create the Oracle account (home region **India West (Mumbai)** or **India South (Hyderabad)**; this can't be changed later).
2. Create an **Ampere (VM.Standard.A1.Flex)** Ubuntu server, 2 OCPU / 12 GB, and open TCP 80, 443, 3478 and UDP 3478, 49152–65535 in its security list.
3. In Cloudflare DNS add `relay` → the server's public IP, **DNS only** (grey cloud).
4. On the server: `sudo bash setup-relay.sh relay.querocura.com you@querocura.com`
5. Set the two values it prints (`QC_TURN_URL`, `QC_TURN_SECRET`) on the Agram server and restart Agram.

Any other Linux server works the same way with the same script.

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
