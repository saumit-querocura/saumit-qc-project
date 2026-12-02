# Turning on password-reset email and the call relay

Both are free and need no payment card. Do these once the cloud server is running. On Fly.io, settings are saved with `fly secrets set NAME=value` and applied automatically.

## 1. Password-reset emails with Brevo (free: 300 emails a day, no card)

### A. In Brevo (about 15 minutes)
1. Go to **brevo.com → Sign up free**, then confirm your email address.
2. **Authenticate your domain**, so emails don't land in spam. Go to **Settings → Senders, domains & IPs → Domains → Add a domain**, enter `querocura.com`, and choose to add the records yourself. Brevo shows 3–4 DNS records (a `brevo-code` TXT, DKIM records, and a DMARC TXT). Add each one at the company that manages querocura.com's DNS, exactly as shown, then click **Authenticate this email domain** in Brevo. It can take from a few minutes to a few hours.
3. **Add the sender**: **Senders → Add a sender** with name `Agram` and email `no-reply@querocura.com`. That address doesn't need a real mailbox once the domain is authenticated.
4. **Get the SMTP details**: **Settings → SMTP & API → SMTP tab**. Note the **Login** (it looks like `8a1b2c001@smtp-brevo.com`), then click **Generate a new SMTP key**, name it `Agram`, and **copy the key now**, because Brevo only shows it once.

### B. On the laptop that hosts Agram (Windows)
1. Open **PowerShell** (Start → type `PowerShell` → Enter) and paste these four lines, replacing the two values in capitals:
   ```powershell
   setx QC_SMTP_HOST "smtp-relay.brevo.com"
   setx QC_SMTP_PORT "587"
   setx QC_SMTP_USER "YOUR-LOGIN@smtp-brevo.com"
   setx QC_SMTP_PASS "YOUR-SMTP-KEY"
   ```
   Then these two, as they are:
   ```powershell
   setx QC_MAIL_FROM "Agram <no-reply@querocura.com>"
   setx QC_PUBLIC_URL "https://laptop-n88n18uo.tail37cd2d.ts.net"
   ```
   Each line should answer `SUCCESS: Specified value was saved.`
2. **Restart Agram fully**: right-click the Agram icon by the clock → **Quit** → **Quit anyway**, then open Agram from the Start menu. Settings are read when it starts.
3. **Check it**: in Agram, go to **Settings → Email**. It should say **On**. Click **Send me a test email** and look in your inbox (and spam, the first time).
4. **Try the real thing**: sign out, click **Forgot password?**, and enter your email.

If Settings → Email says **Off**, it lists what is missing. Usually Agram wasn't fully quit, or a line was mistyped. Run `echo $env:QC_SMTP_HOST` in a **new** PowerShell window to check the setting was saved.

### When you move to the cloud
Use the same values as secrets, replacing the public address with the cloud one:
```
fly secrets set QC_SMTP_HOST=smtp-relay.brevo.com QC_SMTP_PORT=587 QC_SMTP_USER="YOUR-LOGIN@smtp-brevo.com" QC_SMTP_PASS="YOUR-SMTP-KEY" QC_MAIL_FROM="Agram <no-reply@querocura.com>" QC_PUBLIC_URL="https://your-cloud-address"
```

Keep the SMTP key private, like a password. If it ever leaks, delete it in Brevo (SMTP & API → SMTP) and generate a new one.

## 2. Call relay (TURN)

Most calls connect directly. A relay lets the rest connect too: strict office firewalls, some mobile networks, hotel Wi-Fi. You can set up **more than one relay**. Each person's app gets all of them and uses whichever answers, so if one provider has a bad day, calls still connect.

Agram makes a **separate short-lived login for each person** (12 hours by default; change it with `QC_TURN_TTL` in seconds). A login copied out of the app stops working by itself. Your provider keys stay on the server and are never sent to the app.

### Option A: Cloudflare (recommended)

Cloudflare has relay locations in many Indian cities, including Mumbai, Delhi, Chennai, Bengaluru, Hyderabad and Kolkata, and it reaches people through UDP, TCP and TLS on port 443.

1. Sign in at **dash.cloudflare.com**. You can use the same account as your domain.
2. Open **Realtime → TURN Server** (in some accounts it's under **Calls**), then **Create**. Name it `Agram`.
3. Cloudflare shows a **Turn Token ID** and an **API Token**. Copy both now: the API token is shown only once.
4. Set them on the server, never in the app or in chat:
   ```
   setx QC_CF_TURN_KEY_ID "TURN-TOKEN-ID"
   setx QC_CF_TURN_TOKEN "API-TOKEN"
   ```
   In the cloud: `fly secrets set QC_CF_TURN_KEY_ID=... QC_CF_TURN_TOKEN=...`. Fully quit and restart the server.
5. Open **Settings → Calls**. You should see a **Cloudflare** tag. Press **Test the relay from this network**.

Cloudflare includes a free monthly allowance of relayed data, then charges per GB. Check the current figures on the TURN page in the dashboard. Only the calls that can't connect directly use it. If your account asks for a card before you can create a TURN key, use Option C instead.

### Option B: your own relay server (coturn)

On any Linux server you already run (a small VPS in India works well):
```
sudo apt install coturn
```
In `/etc/turnserver.conf`:
```
use-auth-secret
static-auth-secret=A-LONG-RANDOM-SECRET
realm=agram
listening-port=3478
tls-listening-port=5349
cert=/etc/letsencrypt/live/relay.yourdomain.in/fullchain.pem
pkey=/etc/letsencrypt/live/relay.yourdomain.in/privkey.pem
no-cli
```
Then set on the Agram server:
```
fly secrets set QC_TURN_URL="turn:relay.yourdomain.in:3478,turn:relay.yourdomain.in:3478?transport=tcp,turns:relay.yourdomain.in:5349" QC_TURN_SECRET="A-LONG-RANDOM-SECRET"
```
Open UDP and TCP 3478, TCP 5349, and UDP 49152–65535 in the server's firewall. Agram makes coturn logins from the shared secret itself, so you don't create users.

### Option C: Metered (free plan)

1. Go to **metered.ca → TURN Server → Sign up** and choose the free plan.
2. Open **Developers → API key** and copy it. Also note your app's address, shown at the top (like `yourapp.metered.live`).
3. Set:
   ```
   fly secrets set QC_METERED_DOMAIN=yourapp.metered.live QC_METERED_KEY=YOUR-API-KEY
   ```

Any other TURN service with a fixed username and password also works: `QC_TURN_URL`, `QC_TURN_USER` and `QC_TURN_PASS`.

### Both together

Set Cloudflare and Metered (or your own coturn). Agram then uses both. **Settings → Calls** shows each provider and warns if one stops answering, and so does `/api/ops/status` (`call_relays`). A provider that fails is left alone for a short time, then tried again.

### Privacy option: always use the relay

In **Settings → Calls**, an admin can turn on **Always send calls through the relay**. Nobody in a call can then see anyone else's internet address, which can reveal their area or office. Calls may take a moment longer to start, and all call traffic counts against the relay allowance.

### Check it

Press **Test the relay from this network** in Settings → Calls. It tries each way of reaching the relay (UDP, TCP, TLS on port 443) and shows which work from where you are. Then call someone on a different network, such as a phone on mobile data. The call should connect within a few seconds. In the call, the connection badge shows **via relay** when the relay is carrying it.
