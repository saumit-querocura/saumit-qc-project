# Agram on AWS (production)

Everything Agram needs on AWS is described in one file, [`agram.yaml`](agram.yaml). You upload it once in the AWS
console and AWS builds the whole setup. After that, every change merged into `main` is tested, built and deployed
to the server automatically.

All steps below are done in the AWS website and on GitHub. No command line is needed.

## What gets built

| Part | What it does |
|---|---|
| **Server** | One Graviton (ARM) machine in Mumbai (`ap-south-1`), Amazon Linux 2023, **t4g.medium** (2 vCPU, 4 GB) to start. |
| **Data disk** | A separate encrypted disk holds every team's data and the HTTPS certificates. A new server can be attached to it. |
| **Address** | A fixed public IP (Elastic IP). `agram.work` points at it. |
| **HTTPS** | Caddy in front of Agram gets and renews the certificate by itself. HTTP/2 and HTTP/3 are supported, and HTTP redirects to HTTPS. |
| **Backups, layer 1** | The server copies every team's data every day and keeps 14 days (on the data disk). |
| **Backups, layer 2** | AWS takes a snapshot of the whole data disk every night at 02:00 IST and keeps 14 days. |
| **Backups, layer 3** | Encrypted off-site copies go to a private, versioned S3 bucket. The server encrypts them before upload, and the passphrase is made for you and kept in Parameter Store. |
| **Self-repair** | If AWS's hardware fails, the machine moves to healthy hardware with the same disk and IP. If the machine hangs, it reboots. If Agram stops answering for 3 minutes, Agram restarts. If a new version doesn't start, the previous one comes back. |
| **Alerts (email)** | Agram down for 5 minutes (also when the whole machine is off); CPU high for 30 minutes; memory high; data disk 80% full; hardware or machine problems. |
| **Logs** | Kept in CloudWatch for 90 days. The link is in the stack's *Outputs*. |
| **Security** | Only ports 80/443 are open, with no SSH port: administration goes through AWS Systems Manager. Disks are encrypted. IMDSv2 is enforced. Weekly OS security updates are installed. Secrets live in Parameter Store, never in code. |
| **Deploys** | GitHub signs in to AWS on its own (OpenID Connect), so no AWS keys are stored on GitHub. It can only push images and deploy to this one server, and only from `main`. |

## Capacity

The Agram image was tested limited to t4g.medium's 2 CPUs and 4 GB (on an x86 test machine, not a real Graviton):

- 1,000 companies on one server.
- About 620 requests a second at 50 at a time, with 95% answered within 126 ms and zero wrong answers.
- A rush of 300 sign-ins didn't slow other requests (95% answered within 38 ms).
- 670 MB of memory used.

A person using Agram makes a request every few seconds at most, so this is many thousands of people working at the same time.

**To grow:** change the size (see *Bigger server* below). It takes a two-minute restart and goes up to `c7g.2xlarge`.

**Limit:** this is one server. If the AWS zone it runs in has an outage, Agram is offline until AWS recovers it, or until you rebuild it from the latest disk snapshot in another zone. Running across several zones at once needs a different database setup (PostgreSQL). That's worth doing later, when Agram is big enough to need it.

## Cost

Roughly US$25–30 a month in Mumbai:

| Item | Monthly |
|---|---|
| t4g.medium | ~$16 |
| Public IPv4 address | ~$3.6 |
| Disks (50 GB) | ~$5 |
| Snapshots, S3, alarms and logs | a few dollars |

`t4g.small` costs about $8 less. Check the current prices in the AWS Pricing Calculator.

## 1. Before you start (once)

1. Create an AWS account at <https://aws.amazon.com>. A personal credit card is fine.
2. Turn on **MFA** for the root user: *account menu → Security credentials → Assign MFA*.
3. Set a **budget alert**: *Billing → Budgets → Create budget → Monthly cost budget*, for example US$40, with your email.
4. In the top-right region menu, choose **Asia Pacific (Mumbai) ap-south-1**. Use this region for every step below.

## 2. Build the server

1. Download [`agram.yaml`](agram.yaml): on GitHub, open the file and click *Download raw file*.
2. In AWS, open **CloudFormation → Create stack → With new resources**.
3. Choose **Upload a template file**, select `agram.yaml`, then **Next**.
4. Fill in the stack details:
   - **Stack name:** `agram`
   - **Email for alerts:** your email
   - Leave the rest as it is.
5. Click **Next** twice. Tick **I acknowledge that AWS CloudFormation might create IAM resources**, then **Submit**.
6. Wait for `CREATE_COMPLETE`, about 5 minutes.
   - If it fails with *"Provider with url https://token.actions.githubusercontent.com already exists"*, create it again with **Create the GitHub sign-in for AWS** set to `false`.
7. Open your email and **confirm the "AWS Notification – Subscription Confirmation"** message, or alerts won't reach you.
8. Open the stack's **Outputs** tab and keep it open; you'll need these values next.

## 3. Connect GitHub (once)

On GitHub, go to the repository's *Settings → Secrets and variables → Actions → Variables* and add three **repository variables** with the values from *Outputs*:

| Variable | Value from *Outputs* |
|---|---|
| `AWS_DEPLOY_ROLE_ARN` | DeployRoleArn |
| `AWS_INSTANCE_ID` | InstanceId |
| `AWS_ECR_REPOSITORY` | ImageRepositoryUri |

Add `AGRAM_URL` = `https://agram.work` only after step 6. Once it's set, each deploy also checks the live site.

## 4. Settings and secrets (Parameter Store)

Open **Systems Manager → Parameter Store**. For each setting you use, click **Create parameter**:

- **Name:** `/agram/secrets/NAME`
- **Type:** **SecureString**
- **Value:** the setting's value

| Name | For |
|---|---|
| `QC_SMTP_HOST`, `QC_SMTP_PORT`, `QC_SMTP_USER`, `QC_SMTP_PASS`, `QC_MAIL_FROM` | Password-reset and sign-up emails (Brevo; see `store/SETUP.md` §1) |
| `QC_GOOGLE_CLIENT_ID`, `QC_GOOGLE_CLIENT_SECRET` | Google sign-up on the website (see `docs/google-sign-in.md`) |
| `QC_OPS_TOKEN` | Your private status page at `/api/ops/status` (24+ random characters) |
| `QC_CF_TURN_KEY_ID`, `QC_CF_TURN_TOKEN` | The call relay (Cloudflare, 1,000 GB a month free), for calls on strict networks (see `store/SETUP.md` §2) |
| `QC_STATS_OWNERS` | Who can open **Analytics** in the app (product stats and the list of everyone who has an account): emails separated by commas, for example `you@example.com,colleague@example.com`. Each person must have signed up with that email and verified it. |
| `QC_CALLS` | `off` hides voice and video calls in every app and the server refuses them (e.g. until the relay is set up). Delete it, then restart Agram, to turn calls on. |
| `QC_ANDROID_FCM_CREDENTIALS` | Android app notifications: the Firebase service account key, base64 on one line (see `docs/android-native-notifications.md`) |

`QC_BACKUP_KEY` is created for you on first start. **Open it, show the value, and copy it into your password manager.** Without it, the off-site copies can't be opened.

Settings are read when Agram starts. After you add or change one, either restart Agram or run **Deploy to AWS** again:

1. Open **Systems Manager → Run Command → Run command**.
2. Choose **AWS-RunShellScript**.
3. Under *Commands*, enter `/usr/local/bin/agram-run`.
4. Under *Targets*, choose **Choose instances manually** → `agram-server`.
5. Click **Run**.

## 5. First deploy

Merging the pull request into `main` deploys Agram to the new server automatically: *Actions → Deploy to AWS* turns green. You can also start it from *Actions → Deploy to AWS → Run workflow*.

The server now runs but is empty. Nobody uses it yet, because `agram.work` still points at the old host.

**Before merging**, open <https://agram.work> in a browser. It should show Agram with your team; the Mac and Android apps already use this address. The new Windows version built from `main` uses it too.

## 6. Moving day

This takes about 15 minutes of downtime; an evening is best.

1. **A day before:** where `querocura.com`'s DNS is managed, set the TTL of the `agram` record to 300 seconds, so the switch takes effect quickly.
2. Tell the team Agram will be offline for about 15 minutes.
3. **On the computer that hosts Agram now:** right-click the Agram icon by the clock → **Quit** → **Quit anyway**. This closes the databases safely.
4. Press *Windows key + R* and open `%APPDATA%\Agram`. Right-click **team-server** → **Send to → Compressed (zipped) folder**. You now have `team-server.zip`.
5. **Upload it to AWS:**
   1. Open **S3** and the bucket named in *Outputs → BackupBucketName*.
   2. Click **Create folder**, name it `migration`, and open it.
   3. **Upload** `team-server.zip`.
6. **Import it:**
   1. Open **Systems Manager → Run Command → Run command → AWS-RunShellScript**.
   2. Under *Commands*, enter `/usr/local/bin/agram-import s3://BUCKET/migration/team-server.zip`, with your bucket name in place of `BUCKET`.
   3. Under *Targets*, choose **Choose instances manually** → `agram-server`, then **Run**.
   4. When it shows **Success**, open the output. It should end with `Done.`
   - The import keeps whatever was on the server before, and deletes the zip from S3 afterwards.
7. **Point the address at AWS:** change the `agram` **A record** to the *Outputs → ElasticIp* value. Within a few minutes the server gets its HTTPS certificate by itself.
8. **Check:**
   1. Open <https://agram.work> and sign in.
   2. Check your tasks, chats and files are there.
   3. Add the `AGRAM_URL` GitHub variable (step 3).
9. **Retire the old host:**
   - In an administrator Command Prompt on that computer, run `"C:\Program Files\Tailscale\tailscale.exe" funnel reset`. This turns off its public address.
   - Keep its `team-server` folder for a few weeks as an extra backup, then delete it.

## Everyday running

- **Updates:** merging into `main` deploys automatically. There are about 7 seconds of "Reconnecting…", and the apps reconnect on their own. If the new version doesn't answer, the server goes back to the previous version and the GitHub run fails, so you'll see it.
- **Alerts** come by email.
- **Logs:** open the *Outputs → Logs* link. The `agram` stream is the server; the `caddy` stream is HTTPS.
- **Status page:** `https://agram.work/api/ops/status` with your `QC_OPS_TOKEN`.

## Bigger server, bigger disk

- **Bigger server:**
  1. Open **CloudFormation → agram → Update → Use existing template**.
  2. Change **Server size**, then **Next → Submit**.
  3. The server restarts (about two minutes) with the same data and IP.
- **Bigger disk:**
  1. Open **EC2 → Volumes**, select `agram-data`, then **Actions → Modify volume** and enter the new size.
  2. Then run this with Run Command: `xfs_growfs /srv/agram`.

## Moving to a new web address

Agram moved from `agram.querocura.com` to `agram.work` this way, and the same steps work for any later move:

1. Point the new domain's DNS at the *Outputs → ElasticIp* value, **DNS only**: an `A` record for the domain itself (`@`) and one for `www`.
2. In **Run Command → AWS-RunShellScript** on `agram-server`, run:
   `curl -fsSL https://raw.githubusercontent.com/saumit-querocura/saumit-qc-project/main/deploy/aws/move-domain.sh | bash -s -- NEW.DOMAIN OLD.DOMAIN`
3. The new address becomes Agram's address. The old one keeps serving the app for installed apps and signed-in browsers, and its website pages forward to the new one.
4. On GitHub, set the `AGRAM_URL` variable to the new address. If the Store build is set up, set `XFACTOR_CLOUD_URL` too.
5. Optional: update the stack's **Web address** parameter, so a rebuilt server starts with the new address.

## Restoring

- **One team, or everything, from the server's own copies (last 14 days):**
  - Copies are in `/srv/agram/data/backups/` on the server.
  - The steps are in `store/PRODUCTION.md` §3.
- **The whole data disk from a snapshot:**
  1. Open **EC2 → Snapshots**, pick a night, then **Create volume from snapshot**.
  2. Create it in the same zone as the server.
  3. Stop the server, detach `agram-data`, attach the new volume as `/dev/sdf`, and start the server.
- **From the off-site copies (if the AWS account or region were lost):**
  - Download from the S3 bucket.
  - Decrypt with `QC_BACKUP_KEY` (`store/PRODUCTION.md` §3).

Practise one restore every month. A backup you've never restored is only a hope.

## If something is wrong

| Problem | What to do |
|---|---|
| Stack creation failed | The *Events* tab says why. Delete the failed stack and create it again. |
| No HTTPS certificate | The A record must point at the Elastic IP, and ports 80/443 must reach the server. Look in the `caddy` log stream. |
| Deploy failed | The GitHub run shows the server's output and the last 60 lines of Agram's log. The previous version is still running. |
| Settings not applied | Parameters must be under `/agram/secrets/` and be **SecureString**. Then run `/usr/local/bin/agram-run`. |
| The server's first-start log | Run Command: `tail -100 /var/log/agram-setup.log` |
