# Shortcut Inbox deployment and rollback

This feature is review-first: a finance-app notification (bank, wallet, SMS or LINE) or `Get What's On Screen` capture is queued, then the user opens Money Tracker, reviews/edits it, and presses Save. The iOS Shortcut never receives a service-role key and never writes a transaction directly.

## Before deployment

1. Use a separate Supabase project/ref for staging and production. Confirm the project ref and the HTTPS function URL:

   `https://<project-ref>.supabase.co/functions/v1/ingest-shortcut-capture`

2. Generate two independent random secrets locally with a password manager or an approved secret manager. Store only the values in Supabase secrets; do not paste them into chat, a commit, a terminal transcript, or a Shortcut:

   - `MT_SHORTCUT_TOKEN_PEPPER_V1` — at least 32 random bytes, used to verify device Tokens.
   - `MT_SHORTCUT_INBOX_KEY_V1` — an AES-GCM key-ring value, versioned as `v1` by the shared crypto helper.

3. Apply the migration and inspect the resulting policies/RPC grants. The two inbox tables must have no direct `anon` or `authenticated` table access; only the Edge Functions use the service-role client.

## Deploy order

Deploy in this order and complete the smoke checks for each phase before moving on: database migration → authenticated profile/ingestion/Inbox Edge Functions → web client → native Shortcuts. The outcome migration (`202612030001_shortcut_ingest_outcome.sql`) must land before the functions that call `mt_shortcut_record_outcome`; both functions tolerate its absence (ingest skips the record, the token list falls back to the old columns), so a partial deploy degrades without failing. Run from the repository root. Use the project-link/profile mechanism approved for the deployment environment; do not include secret values in command arguments or logs.

```sh
# Phase 1: migration and grants first
supabase db push

# Phase 2: Edge Functions
supabase secrets set --env-file /secure/secret-file
supabase functions deploy shortcut-parser-profiles
supabase functions deploy ingest-shortcut-capture --no-verify-jwt
supabase functions deploy manage-shortcut-tokens
supabase functions deploy shortcut-inbox
```

Only `ingest-shortcut-capture` may use `--no-verify-jwt`: it authenticates the one-time device Token itself. `shortcut-parser-profiles`, `manage-shortcut-tokens`, and `shortcut-inbox` must retain gateway JWT verification and resolve the signed-in user before constructing an admin client.

Confirm the scheduled cleanup job exists and is enabled. Its job removes expired ciphertext and retains the dedupe receipt for the configured retention period.

### Phase 3: web client and Phase 4: native Shortcut

1. Sign in to Money Tracker.
2. Open **เพิ่มเติม → ตั้งค่า → เชื่อมต่อ iOS Shortcut**.
3. Create a labelled device Token and copy it immediately. The plaintext Token is shown once; it is not retrievable from the app or API later.
4. Use `outputs/money-tracker-shortcut-simple-setup-th.md`: the Shortcut sends only `raw_text` and `capture_method`; the server parses UOB, SCB Connect, and LINE Wallet.
5. Paste the Token into the `Authorization: Bearer ...` header and use the production ingestion URL shown in that guide.
6. Run a harmless synthetic or personal notification. Switch to the Inbox and review/edit before pressing Save; the Shortcut never writes a transaction directly.

To add UCHOOSE or another bank app, create a profile in the authenticated web settings with two sanitized local samples. The browser sends only the bounded `compiled_rule`; it never sends the raw samples. After saving, add `MT-PROFILE:<six-character-code>` as a Text action in the per-device Notification Automation, followed by Title/Subtitle/Message/Body. A matched profile queues a structured capture; a changed/hidden format queues `needs_review`; explicit OTP/marketing exclusions return `ignored` without an Inbox row.

Profile setup path: **เพิ่มเติม → ตั้งค่า → รูปแบบแจ้งเตือนธนาคาร → เพิ่มแอปธนาคาร**. The guided flow has three steps: paste two notifications, confirm direction/amount/anchors, then run both local samples before activating. Existing profiles open their metadata page; choose **เรียนรู้รูปแบบใหม่** to replace the rule with a fresh local test.

Publish the matching web release only after the migration and functions are healthy. Then build/import both native Shortcuts with the same endpoint and device Token. The generated workflows capture one offset-bearing `captured_at` at startup; do not copy a timestamp from another run.

### Notification automation check

Importing a `.shortcut` does not install an iPhone Personal Automation. On the iPhone, create `Shortcuts → Automation → Notification`, select every finance app the user has (bank apps, wallets, Messages for bank SMS, LINE for bank Official Accounts) in one automation where iOS allows multiple apps, choose **Run Immediately**, and add `Run Shortcut → Money Tracker - Notification Inbox` with the `Notification` Magic Variable (or a `Text` action that joins Title/Subtitle/Body) as input. A normal notification without this device-local trigger cannot reach the ingestion endpoint. See `outputs/money-tracker-shortcut-simple-setup-th.md` §2 for the user-facing steps and the LINE/Messages privacy filter.

The native notification workflow reads **Shortcut Input** as its first action with an explicit `ExtensionInput` binding. Workflows built before December 2026 placed `Get Text from Input` after the date actions with no explicit input, so it read the formatted date instead of the notification and every request was rejected as unreadable. Rebuild and re-sign on macOS (`python3 scripts/build_ios_shortcuts.py`) and ask users to replace the old file. The notification workflow no longer opens Quick Look (it ran for every notification under Run Immediately); a missing input still shows a diagnostic and stops before `Get Contents of URL`.

The app's token screen shows the last ingest outcome per Token (**ได้รับล่าสุด**, outcome label, **เข้า Inbox ล่าสุด**). Use it as the first diagnostic: an unchanged time means the Automation never ran or the Token is wrong; `ข้าม: …` means the text arrived but was not financial.

### Unrecognized notification handling

For `capture_method: line_notification` (every notification path), ingestion never discards a financial-looking message just because no parser matches:

1. A built-in parser match queues a complete capture as before.
2. Otherwise, a known bank anchor with missing fields, or text that has both a transaction word and an amount, is queued encrypted as `source: unrecognized`, `parse_status: needs_review`, `reason: unrecognized_format | incomplete_fields`, with `amount_hint`/`direction_hint` only inside the encrypted payload. The list preview shows source, reason and capture time only.
3. OTPs, promotions, chat-like text and empty input return `200 {"status":"ignored","reason":...}`. So do declined/failed movements (`failed`), payment reminders (`reminder`) and statement summaries (`statement`), unless the text explicitly confirms a completed payment; `otp`, `failed`, `reminder` and `statement` are dropped even when a known bank anchor matches, and failed transfer screens are never parsed as slips. These three new reasons are stored as the existing `ignored_not_financial` outcome, so no migration is needed. Nothing is encrypted or stored except the Token's `last_outcome` code.
4. A `MT-PROFILE` marker whose profile is missing, disabled or undecryptable falls back to steps 1–3 instead of returning `400`.

`whats_on_screen` captures keep the explicit `400 invalid_capture` response, because the user is watching the Quick Look result. A known bank format needs only its amount: a short preview without the balance is queued, the same as from a notification.

The generated workflows wait up to 15 seconds for the server. A Shortcut installed before that keeps 60 seconds until it is installed again.

### Slip image capture

`Money Tracker - Slip ล่าสุด` finds the newest photo created in the last 15 minutes, runs Live Text on the device, and posts the OCR text only when an on-device keyword match (`สำเร็จ|successful|completed|จำนวนเงิน|เลขที่รายการ|รหัสอ้างอิง|transaction`) passes. The image is never uploaded. It posts `capture_method: slip_image`, which is unattended (triggered by an App **Is Closed** automation for SCB EASY / TrueMoney, or Back Tap / Action Button), so it follows the same no-`400` rules as notifications:

1. `parseSlipText` (`_shared/shortcut_slip_parser.ts`, parser version `shortcut-slip-1`) needs a success word and an amount. With a reference or an exact time it queues a complete capture (`source: scb_easy_slip | truemoney_slip | bank_slip`, direction `debit`, merchant = payee, account suffix = payer). The reference/time keeps the dedupe identity strong, so the automation and a manual run of the same slip collapse to one row.
2. A slip with an amount but no reference/time queues `needs_review` / `incomplete_fields` with encrypted hints.
3. Anything else goes through the notification gate: financial-looking text becomes `needs_review` / `unrecognized_format`, everything else returns `200 ignored`.

The workflow notifies only when the response `status` is `queued`, so a repeat run on an already-sent slip stays silent. The web Inbox flags **อาจซ้ำ** (amber `status-pill`) when two readable items share amount and direction, come from different `capture_method`s and are within 10 minutes, or when an item matches a saved `ios_shortcut` transaction on date, type and amount. It never removes either row.

No migration is required for slips: `capture_method` and `source` live only inside the encrypted payload.

## Synthetic smoke test

Use only a fixture such as the SCB text in `work/fixtures/scb-single.input.json`. The expected first response is HTTP `202` with `{ "status": "queued", "duplicate": false }`. Repeating the exact same payload must return HTTP `200` with `{ "duplicate": true }` and the same `capture_id`.

Verify in the app that the item appears in Transactions → Shortcut Inbox, opens a draft without saving, preserves the raw-text disclosure in collapsed form, and is consumed only after the user presses Save. A failed acknowledgement may leave a local retry receipt, but it must never create a second transaction.

### Multi-transaction and partial-result smoke

1. Use a synthetic `Get What's On Screen` fixture with two adjacent UOB Thai/English pairs. The response must be HTTP `202`, `found: 2`, `queued: 2`, `duplicate: 0`, `failed: 0`, and two ordered results. Confirm exactly two independent Inbox rows; the Thai/English copies must not become four rows.
2. Open the first Inbox item, review/edit it, and press **Save**. Confirm that the second item remains pending, then open and save it separately. Saving one item must not consume or alter the other.
3. Send the same two-pair fixture again. It must return HTTP `200` with `duplicate: 2` and the same two capture IDs; no new rows should appear.
4. Use a fixture with one complete SCB/UOB group followed by an anchored group missing its required screen suffix. Expect HTTP `202`, `status: partial`, `queued: 1`, `duplicate: 0`, `failed: 1`, and a failed ordinal only. The readable item must still be reviewable in Inbox; recapture or enter the failed item manually.
5. If the response is `ingest_failed`, rerun the identical Shortcut input. The first request may have inserted some rows before the infrastructure error; dedupe must report those as duplicates and insert only the remaining rows.

### Date and retry boundary smoke

1. Use two synthetic UOB groups dated `24/10` and `25/10` in one screen. Confirm two Inbox drafts retain those distinct dates after claim and decrypt; neither uses the other group's date.
2. Repeat with a transaction at the Bangkok midnight boundary (for example `23:59` and `00:01`). Confirm the date comes from the transaction text/timezone, not the server's UTC date.
3. Submit an otherwise timeless capture twice with `captured_at` values in the same five-minute bucket. Confirm the second response is `duplicate`.
4. Submit the same timeless capture more than five minutes later. It may queue as a new item; verify the warning/date and do not save without review.

### Unrecognized notification and outcome smoke

1. Send a synthetic notification for an unsupported bank, e.g. `{"raw_text":"บัญชี x-1234 เงินออก 500.00 บาท คงเหลือ 1,234.56 บาท","capture_method":"line_notification"}`. Expect `202 {"status":"queued","needs_review":true}`. The Inbox shows **แจ้งเตือนที่ยังอ่านไม่ได้** with no amount; after opening it, **สร้างรายการเอง** pre-fills 500.00 as an expense.
2. Repeat it within five minutes: `200` duplicate with the same `capture_id`.
3. Send `OTP=123456 สำหรับชำระ 1,000.00 บาท`: `200 {"status":"ignored","reason":"otp"}` and no Inbox row.
4. Open the token screen and confirm **ได้รับล่าสุด** moved and shows `ข้าม: รหัส OTP`, while **เข้า Inbox ล่าสุด** still shows the time of step 1.

### Slip smoke

1. Post a synthetic SCB EASY slip OCR text (made-up names/numbers, including `โอนเงินสำเร็จ`, a date/time, `รหัสอ้างอิง` and `จำนวนเงิน`) with `capture_method: slip_image`. Expect `202 queued`; the Inbox row shows SCB · สลิป with the amount.
2. Send it again a few minutes later with a new `captured_at`: `200 duplicate`, same `capture_id`.
3. Send a slip without reference or time: `202 queued` with `needs_review: true`.
4. Send photo text with no slip keywords (e.g. a menu with a price): `200 ignored`, no Inbox row.
5. With a matching `line_notification` capture of the same amount in the Inbox, confirm both rows show **อาจซ้ำ** in light and dark mode.

### Custom profile smoke

1. Use synthetic UCHOOSE-like purchase and refund notifications containing the generated marker. Confirm one complete `custom_profile` capture per message, with the stable profile UUID in the encrypted payload and no marker in stored `raw_text`.
2. Change the notification format or hide previews. Confirm the response queues `needs_review` and the list preview shows only profile name/id, capture time, and `ต้องตรวจเอง`; no guessed amount, merchant, suffix, or raw text appears until claim.
3. Send a synthetic OTP/marketing message matching `mustNotContain`. Confirm HTTP `200 {"status":"ignored"}` and no new Inbox row.
4. Rename or bump the profile version, then retry the same complete/unparsed message. Confirm dedupe identity remains tied to the stable profile UUID, not the mutable display name/version.

## Rollback

1. If ingestion is unsafe, revoke the affected device Token in the app immediately. This blocks new captures without deleting the review inbox.
2. If the release itself is faulty, roll back the web assets and Edge Function versions together. Keep the database migration and encryption key available while existing ciphertext is being reviewed.
3. Never delete `MT_SHORTCUT_INBOX_KEY_V1` while ciphertext may still exist. A key rotation requires a new key version, decrypt/re-encrypt migration, and a tested retention window.
4. After rollback, run the synthetic duplicate and revoked-Token smoke checks again. Do not use real bank notifications as a rollback test.

## Evidence required before production

- `supabase test db --workdir supabase` succeeds against a running local Supabase/Docker stack.
- All Edge Function tests and `node --test tests/*.test.js` pass.
- iOS checks cover notification and screen entry paths, multi-block ordering, bilingual UOB grouping, partial-result counts, light/dark 320px layout, closed-app ingestion, network loss/retry, claim conflict, dismiss/restore, and transfer editing.
- Production evidence must show that responses and logs contain only stable status/counts, item ordinals, IDs, and error codes—never source text, amount, merchant, card/account suffix, decrypted payloads, device Tokens, or encryption keys. Evidence should include a two-item screen, one partial unreadable item, and an independent review/Save of each Inbox row.
- Logs contain only stable error codes and request IDs; never raw text, decrypted payloads, device Tokens, or encryption keys.
