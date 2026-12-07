# Agram call relay on Oracle Cloud "Always Free"

About 45 minutes, once. You end up with your own relay in India that every Agram call can use, with about
10 TB of relayed traffic a month at no cost.

## 1. Create the Oracle account (15 min)

1. Go to **https://www.oracle.com/cloud/free/** and click **Start for free**.
2. Country **India**, your name, and an email you check. Verify the email.
3. Fill in:
   - **Cloud Account Name:** `querocura` (this is your "tenancy"; write it down, you sign in with it).
   - **Home Region:** **India West (Mumbai)** or **India South (Hyderabad)**. ⚠️ This can never be changed,
     and the free Ampere servers only exist in your home region.
4. Address and mobile number (OTP).
5. **Payment verification:** a Visa or Mastercard **credit** card works best; many debit and RuPay cards are
   refused. International/online transactions must be on for the card. Oracle places a small temporary hold
   that is reversed. You are **not** charged for Always Free resources.
6. Wait for the "Your account is ready" email (minutes, sometimes an hour). Sign in at
   **https://cloud.oracle.com** with the Cloud Account Name, then your email and password.

**Never charged by accident:** stay on the free tier. Don't click **Upgrade to Pay As You Go**. Only create things
marked **Always Free-eligible**. Optional: **Billing & Cost Management → Budgets → Create budget**, amount ₹100,
alert at 1%. You get an email if anything ever costs money.

## 2. Create the server (10 min)

1. Menu (☰) → **Compute → Instances → Create instance**.
2. **Name:** `agram-relay`.
3. **Image and shape → Edit:**
   - **Change image:** **Canonical Ubuntu 24.04** (or 22.04).
   - **Change shape:** **Ampere → VM.Standard.A1.Flex**, **2 OCPUs, 12 GB memory**. The free allowance is
     4 OCPUs/24 GB in total, so the other half stays free for moving the Agram server here later.
4. **Networking:** keep **Create new virtual cloud network** and **Assign a public IPv4 address: Yes**.
5. **Add SSH keys:** **Generate a key pair for me**, then **Save private key**. Keep this `.key` file safe
   (move it to `C:\Users\<you>\.ssh\agram-relay.key`). Without it you can't log in.
6. **Boot volume:** leave the default size.
7. Click **Create**. When it shows **Running**, copy the **Public IP address**.

**"Out of capacity for shape VM.Standard.A1.Flex"** is common. Try again later (early morning works best), or
try 1 OCPU / 6 GB. Don't pick a paid shape.

## 3. Open the cloud firewall (5 min)

1. On the instance page, click the **Subnet** link, then **Security Lists → Default Security List**.
2. **Add Ingress Rules.** Add each row with **Source CIDR** `0.0.0.0/0`:

| IP Protocol | Destination Port Range | What for |
|---|---|---|
| TCP | 80 | Getting the HTTPS certificate |
| TCP | 443 | Relay over TLS (gets through office firewalls) |
| TCP | 3478 | Relay over TCP |
| UDP | 3478 | Relay over UDP (best quality) |
| UDP | 49152-65535 | The relayed audio and video |

SSH (TCP 22) is already there.

## 4. Point `relay.querocura.com` at the server (2 min)

Cloudflare → **querocura.com → DNS → Records → Add record**:
- **Type:** A, **Name:** `relay`, **IPv4 address:** the server's public IP.
- **Proxy status:** click the orange cloud so it turns **grey (DNS only)**. ⚠️ The relay doesn't work through
  Cloudflare's proxy.

## 5. Log in to the server (5 min)

On your Windows computer, open **PowerShell** and run these lines (fixes the key's permissions, which SSH insists on):
```
icacls "$env:USERPROFILE\.ssh\agram-relay.key" /inheritance:r
icacls "$env:USERPROFILE\.ssh\agram-relay.key" /grant:r "$($env:USERNAME):R"
ssh -i "$env:USERPROFILE\.ssh\agram-relay.key" ubuntu@PUBLIC-IP
```
Type `yes` the first time. You're in when the prompt looks like `ubuntu@agram-relay:~$`.

## 6. Install the relay (5 min)

On the server:
```
curl -fsSLO https://raw.githubusercontent.com/saumit-querocura/saumit-qc-project/main/scripts/relay/setup-relay.sh
sudo bash setup-relay.sh relay.querocura.com YOUR-EMAIL
```
YOUR-EMAIL gets Let's Encrypt's notices about the certificate (it renews by itself).

It ends with a box showing two `setx` lines. If it stops early, it says why (most often: the DNS record from
step 4 isn't there yet, or is still orange).

## 7. Connect Agram to it (2 min)

1. On the computer running the Agram server, open **Command Prompt** and paste the two `setx` lines from step 6.
2. Remove Metered so it stops using your balance (optional but recommended):
   ```
   reg delete HKCU\Environment /v QC_METERED_KEY /f
   reg delete HKCU\Environment /v QC_METERED_DOMAIN /f
   ```
3. Quit Agram from the tray icon (right-click, **Quit**) and open it again.
4. **Settings → Calls:** you should see **Own relay server**. Press **Test the relay from this network**:
   UDP, TCP and TLS should all show ✓.
5. Call a phone on mobile data. It should connect within seconds.

## Looking after it

- **Updates:** Ubuntu installs security updates by itself. Once a month: `sudo apt update && sudo apt upgrade -y`.
- **Status:** `sudo systemctl status coturn`. Logs: `sudo journalctl -u coturn -n 50`.
- **Change the secret** (if it ever leaks): `sudo rm /etc/coturn/agram-secret && sudo bash setup-relay.sh …`, then
  set the new `QC_TURN_SECRET` in Agram.
- **Idle servers:** Oracle may reclaim Always Free servers that stay almost completely idle for 7 days. A relay
  that carries calls is not idle. If your team rarely calls, keep an eye on the "idle" emails from Oracle.
