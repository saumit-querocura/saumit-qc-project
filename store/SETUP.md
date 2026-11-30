# Turning on password-reset email and the call relay

Both are free and need no payment card. Do these once the cloud server is running. On Fly.io, settings are saved with `fly secrets set NAME=value` and applied automatically.

## 1. Password-reset emails with Brevo (free: 300 emails a day, no card)

### A. In Brevo (about 15 minutes)
1. Go to **brevo.com → Sign up free**, then confirm your email address.
2. **Authenticate your domain**, so emails don't land in spam. Go to **Settings → Senders, domains & IPs → Domains → Add a domain**, enter `querocura.com`, and choose to add the records yourself. Brevo shows 3–4 DNS records (a `brevo-code` TXT, DKIM records, and a DMARC TXT). Add each one at the company that manages querocura.com's DNS, exactly as shown, then click **Authenticate this email domain** in Brevo. It can take from a few minutes to a few hours.
3. **Add the sender**: **Senders → Add a sender** with name `X-factor` and email `no-reply@querocura.com`. That address doesn't need a real mailbox once the domain is authenticated.
4. **Get the SMTP details**: **Settings → SMTP & API → SMTP tab**. Note the **Login** (it looks like `8a1b2c001@smtp-brevo.com`), then click **Generate a new SMTP key**, name it `X-factor`, and **copy the key now**, because Brevo only shows it once.

### B. On the laptop that hosts X-factor (Windows)
1. Open **PowerShell** (Start → type `PowerShell` → Enter) and paste these four lines, replacing the two values in capitals:
   ```powershell
   setx QC_SMTP_HOST "smtp-relay.brevo.com"
   setx QC_SMTP_PORT "587"
   setx QC_SMTP_USER "YOUR-LOGIN@smtp-brevo.com"
   setx QC_SMTP_PASS "YOUR-SMTP-KEY"
   ```
   Then these two, as they are:
   ```powershell
   setx QC_MAIL_FROM "X-factor <no-reply@querocura.com>"
   setx QC_PUBLIC_URL "https://laptop-n88n18uo.tail37cd2d.ts.net"
   ```
   Each line should answer `SUCCESS: Specified value was saved.`
2. **Restart X-factor fully**: right-click the X-factor icon by the clock → **Quit** → **Quit anyway**, then open X-factor from the Start menu. Settings are read when it starts.
3. **Check it**: in X-factor, go to **Settings → Email**. It should say **On**. Click **Send me a test email** and look in your inbox (and spam, the first time).
4. **Try the real thing**: sign out, click **Forgot password?**, and enter your email.

If Settings → Email says **Off**, it lists what is missing. Usually X-factor wasn't fully quit, or a line was mistyped. Run `echo $env:QC_SMTP_HOST` in a **new** PowerShell window to check the setting was saved.

### When you move to the cloud
Use the same values as secrets, replacing the public address with the cloud one:
```
fly secrets set QC_SMTP_HOST=smtp-relay.brevo.com QC_SMTP_PORT=587 QC_SMTP_USER="YOUR-LOGIN@smtp-brevo.com" QC_SMTP_PASS="YOUR-SMTP-KEY" QC_MAIL_FROM="X-factor <no-reply@querocura.com>" QC_PUBLIC_URL="https://your-cloud-address"
```

Keep the SMTP key private, like a password. If it ever leaks, delete it in Brevo (SMTP & API → SMTP) and generate a new one.

## 2. Call relay (TURN) with Metered (free plan)

Most calls connect directly. A relay lets the rest (strict office firewalls, some mobile networks) connect too.

1. Go to **metered.ca → TURN Server → Sign up** and choose the free plan.
2. In the dashboard, open **TURN Server → Credentials** (or "Add credential"). Metered shows a list of servers and a **username** and **password**.
3. **Easiest:** in Metered, open **Developers → API key**, copy it, and set your app's address (shown at the top, like `yourapp.metered.live`). X-factor then fetches fresh, short-lived relay logins by itself:
   ```
   setx QC_METERED_DOMAIN "yourapp.metered.live"
   setx QC_METERED_KEY "YOUR-API-KEY"
   ```
   (In the cloud: `fly secrets set QC_METERED_DOMAIN=yourapp.metered.live QC_METERED_KEY=...`.) Fully quit and reopen X-factor, then check **Settings → Calls → Relay on**.

   **Or, with a fixed login** (use the addresses Metered shows; this is the usual set):
   ```
   fly secrets set QC_TURN_URL="turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:80?transport=tcp,turn:global.relay.metered.ca:443,turns:global.relay.metered.ca:443?transport=tcp" \
                   QC_TURN_USER="USERNAME" QC_TURN_PASS="PASSWORD"
   ```
4. Test it: call someone who is on a different network, such as a phone on mobile data. The call should connect within a few seconds.

You can watch relay usage in the Metered dashboard. Check its current free allowance there; only the few calls that can't connect directly use it.
