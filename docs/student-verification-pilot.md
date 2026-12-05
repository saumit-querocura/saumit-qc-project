# Agram Student: non-biometric verification pilot

**Off by default. Do not collect real evidence before the pilot launch checks pass.**
Students get Personal Premium at ₹0 only after an eligible verification is approved.
Early access and student verification are separate; no billing integration is involved.

## Flow and limitations

1. A signed-in, email-verified applicant confirms consent and adult eligibility.
2. The server issues a one-time, 15-minute challenge bound to that account and session.
   The applicant uploads a current school ID and uses the camera for a fresh photo
   containing the challenge code. The client re-encodes JPEGs and checks exposure
   and contrast; the server checks dimensions, size, type, expiry and duplicate
   bytes within the attempt. No face detection, matching, recognition or embeddings
   are used. A camera capture or a code written on paper is not proof of identity
   or proof of genuine liveness and can be spoofed. Neither auto-approves the plan.
3. A separate, authorised operator unlocks access using fresh authenticator TOTP.
   They check the fresh code, card readability and current enrollment through
   institution-backed evidence. They do not compare faces. An email domain alone
   is not proof of current enrollment. Operators cannot decide their own cases.
4. A decision records only status, timestamps, evidence basis, reviewer ID and
   expiry. Photos and capture code are removed on review or withdrawal, and are
   purged by scheduled cleanup when their short pending retention expires.
   No identity photos go to team files, analytics, account exports, logs,
   third-party OCR systems or Agram's normal backup directory. Account deletion
   erases this evidence; account exports include verification status/expiry.
   Keep access to the evidence store and any independent backups restricted.

## Activation checklist

- Name who owns reviewing and privacy operations. Verify the process for
  institution-backed enrollment validation, appeals, candidate access requests
  and an accessible alternative when applicants cannot use the camera/code.
- Review child-data, notice and consent requirements for each launch market.
  The checkbox is an adult declaration, not age assurance. Do not enable a
  broadly available photo collection pilot until applicable safeguards are
  checked. The UI does not accept photos from applicants who declare under 18;
  no parental-consent or youth verification system has been implemented.
- Set `QC_STUDENT_REVIEWERS` to the explicit platform operators' comma-separated
  verified account emails. Reviewers require authenticator TOTP. Team admin status
  alone never grants access.
- Use a private existing `QC_STUDENT_EVIDENCE_DIR` **outside** Agram's data and
  normal backup tree (0700 on Linux; restrictive service-user ACL on Windows).
  Set a separate 256-bit random hex `QC_STUDENT_EVIDENCE_KEY` through the hosting
  secret store. Do not use or change the existing application encryption key.
- Set `QC_STUDENT_EVIDENCE_DAYS` (1–14) and `QC_STUDENT_VERIFICATION_DAYS`
  (7–366) only after the owner approves retention and renewal. The service
  does not guess defaults. Test disposal and applicant/reviewer permissions
  before setting `QC_STUDENT_VERIFICATION=on`.
- Test one synthetic application end to end, camera denied/closed on Android,
  unauthorised review, account withdrawal, admin removal, and scheduled purging.
  Keep directory/key configured when turning intake off so scheduled purge
  still runs. Dispose of the isolated evidence store under the retention
  policy before permanently removing the configuration.
