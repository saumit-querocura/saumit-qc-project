# Agram's call relay on Oracle Cloud (Always Free)

> The simpler choice is Cloudflare's relay (1,000 GB a month free, nothing to run): see `store/SETUP.md` §2. Use this when you want 10 TB a month and Oracle has free servers available.

Most calls go directly between people. The rest go through a **relay** (TURN): calls from strict office firewalls, some mobile networks, and hotel Wi-Fi. This folder builds that relay on Oracle Cloud's **Always Free** tier:

| | Always Free allowance | This relay uses |
|---|---|---|
| Server | 4 Arm cores, 24 GB in total | 2 cores, 12 GB (2 Gbit/s of network) |
| Disk | 200 GB | 50 GB |
| Outbound traffic | **10 TB a month** | Agram keeps to 8 TB (80%) |

## How daily call time is worked out

The Agram server (on AWS) shares the relay's monthly traffic fairly. Every day:

- **Left this month:** 8 TB minus the relay traffic used so far.
- **Each person's share today:** what's left this month ÷ the days left in the month ÷ the people who used Agram in the last 30 days.
- **Minutes:** that share ÷ the cost of a minute.
  - The cost of a minute is the traffic of one relayed minute times the share of call time that actually uses the relay. That share is measured from real calls, starting from a cautious 30%.
  - Voice gets 35% of each person's share; video gets 65%.
- **Limits:** at most 240 minutes of voice and 120 of video a day. At least 10 minutes of voice and 5 of video.

With the full 8 TB available, that's roughly:

| Active people | Voice a day | Video a day |
|---|---|---|
| up to 500 | 4 h | about 1½–2 h |
| 2,000 | about 4 h | about 25 min |
| 10,000 | about 45 min | 5 min |

People see their time today under **Settings → Calls**. A call shows "N min left today" in its last 10 minutes, with a warning two minutes before the end, and then ends for that person. Times reset at midnight (India time).

If the month's 8 TB is ever used up, Agram stops handing out relay logins until the 1st. Calls still connect directly, as most do anyway, so the free 10 TB is never passed. On relayed connections the app also uses a slightly lower bitrate (video up to 800 kbit/s), which still looks clear.

Each of these can be changed in AWS Parameter Store (`/agram/secrets/NAME`), followed by a restart:

- `QC_RELAY_MONTHLY_GB`: default `10240`.
- `QC_RELAY_BUDGET_SHARE`: default `0.8`.
- `QC_CALL_MAX_VOICE_MIN` and `QC_CALL_MAX_VIDEO_MIN`: default `240` and `120`.
- `QC_CALL_MIN_VOICE_MIN` and `QC_CALL_MIN_VIDEO_MIN`: default `10` and `5`.
- `QC_CALL_LIMITS=off`: turns the limits off.

## 1. Oracle Cloud account (once)

1. Sign up at <https://signup.cloud.oracle.com>.
   - **Home region: India West (Mumbai)**, close to the AWS server. Always Free servers can only be made in the home region, and it can't be changed later.
   - Oracle checks your card with a small temporary charge. Always Free resources cost nothing.
2. **Recommended:** upgrade to **Pay As You Go**: *Billing → Upgrade and manage payment*. Always Free stays free, but on a free-trial-only account Oracle can reclaim servers it considers idle, and a relay is idle most of the time. With Pay As You Go it won't. Arm servers are also easier to get.
3. Set a **budget alert**: *Billing → Budgets → Create budget*, for example ₹100 a month, with your email. Agram stays inside the free tier, so this is only a safety net.

## 2. Make a secret for the relay

In PowerShell on your computer:

```powershell
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object {[char]$_}) | Set-Clipboard
```

The secret is now copied. Paste it somewhere private for steps 3 and 5, and don't send it in chat.

## 3. Build the relay

1. Download [`agram-relay-oracle.zip`](agram-relay-oracle.zip): open it on GitHub, then click *Download raw file*.
2. In Oracle Cloud, open **☰ → Developer Services → Resource Manager → Stacks → Create stack**.
3. Choose **My configuration**, then **.Zip file**, and upload `agram-relay-oracle.zip`. Click **Next**.
4. Fill in the variables:
   - **turn_secret:** paste the secret from step 2.
   - **turn_domain:** leave it as `turn.querocura.com`.
   - Leave the rest as it is.
5. Click **Next**, tick **Run apply**, then **Create**.
6. Wait for the job to show **Succeeded** (about 3 minutes).
   - If it fails with **"Out of host capacity"**, Oracle has no free Arm servers in Mumbai right now. Try again in a few hours: *Stack → Apply*. Or set **shape** to `VM.Standard.E2.1.Micro`. That works, but it has only 50 Mbit/s, which is enough for about 30 relayed video calls at once.
7. Open the job's **Outputs** and keep these two values:
   - `relay_public_ip`
   - `agram_turn_url`

## 4. Point the address at it

In Cloudflare DNS for `querocura.com`, add:

- **Type:** `A`
- **Name:** `turn`
- **IPv4 address:** `relay_public_ip`
- **Proxy status:** **DNS only**, the grey cloud. A relay can't work behind Cloudflare's proxy.

Within 20 minutes the relay gets its HTTPS certificate by itself, for the encrypted relay on port 443.

## 5. Tell Agram about the relay

In AWS: **Systems Manager → Parameter Store**. Create two **SecureString** parameters:

| Name | Value |
|---|---|
| `/agram/secrets/QC_TURN_URL` | `agram_turn_url` from step 3 |
| `/agram/secrets/QC_TURN_SECRET` | the secret from step 2 |

If `/agram/secrets/QC_CF_TURN_KEY_ID` and `/agram/secrets/QC_CF_TURN_TOKEN` exist (Cloudflare's relay), delete them. Otherwise some calls would use Cloudflare's relay, which charges beyond its own free amount.

Then restart Agram: **Run Command → AWS-RunShellScript**, enter `/usr/local/bin/agram-run`, choose `agram-server`, then **Run**.

## 6. Check it

1. In Agram, open **Settings → Calls**. It should show **Relay on** and **Agram relay (Oracle)**, with your call time for today.
2. Click **Test the relay from this network**. UDP, TCP and TLS should all show ✓.
   - If TLS shows ✕, the certificate isn't there yet. Wait 20 minutes after the DNS record.

## Everyday running

- **Nothing to do.** Security updates install themselves, and the server restarts at night only if one needs it. If the relay process stops, it restarts within seconds.
- **Traffic used this month:** Oracle's *Billing → Cost analysis*, or Agram's status page (`/api/ops/status`, `call_budget`). The status page shows the budget, the amount used, active people, the relay share and today's limits.
- **Bigger relay:** *Stack → Edit → Variables*, set `ocpus` to `4` and `memory_gb` to `24`, then **Apply**. The server restarts (a few minutes), and calls connect directly meanwhile.
- **Setup log:** if something looks wrong, use *Compute → Instances → agram-relay → Run command*: `tail -50 /var/log/agram-relay-setup.log`.
