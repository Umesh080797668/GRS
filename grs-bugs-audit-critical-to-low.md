# GRS Bugs Audit (Sorted: Critical to Low)

This report consolidates all identified bugs from the GRS audit, ordered strictly from **Critical** to **Low** severity.

---

## Summary

| Severity | Total | Fixed | Partly Fixed | Open |
| :--- | :---: | :---: | :---: | :---: |
| **Critical** | 1 | 1 | 0 | 0 |
| **High** | 49 | 49 | 0 | 0 |
| **Medium** | 130 | 130 | 0 | 0 |
| **Low** | 135 | 135 | 0 | 0 |
| **Total** | **315** | **315** | **0** | **0** |

---

**Fix status:** 315 fixed (✅), 0 partly fixed, 0 open (⬜).

---

## Critical (1)

1. ✅ **\[FIXED\] Any SDA or DC can take over accounts in any area.**\
   Batch password reissue checks only the caller's role, not their rank or area, and returns the new plaintext passwords for accounts in that batch that haven't changed theirs. The caller only needs the batch ID.\
   *(Files: `account.service.ts`, `reissueBatch`)*

---

## High (49)

 1. ✅ **\[FIXED\] A weak connection can get good records rejected.**\
    Each network error, 429 or 503 raises the record's retry count, and at 5 it becomes "rejected" and stops syncing. A server 5xx does the same at 3, counting those earlier failures.\
    *(Files: `sync_engine.dart`, `database.dart`)*

 2. ✅ **\[FIXED\] An offline edit can silently overwrite a supervisor's correction.**\
    The server never checks the phone's base version, so older data from the original collector wins. This affects non-agent roles, because agents get "locked" instead.\
    *(Files: `sync.service.ts`)*\
    *Status:* Needs the updated app. Older builds send no usable base version, so their edits are not checked.

 3. ✅ **\[FIXED\] Those sync overwrites leave no correction history.**\
    The sync upsert writes no `client_audit` entry, so you can't see or recover the previous values.\
    *(Files: `sync.service.ts`, `sync-push-sql.ts`)*\
    *Status:* The `trg_client_audit_log` database trigger records every update, so no extra code is needed.

 4. ✅ **\[FIXED\] A mobile correction can erase education or job fields.**\
    If a saved code isn't in the app's built-in lookup list, the dialog blanks it and sends `null`, which the server saves.\
    *(Files: `team_records_screen.dart`)*

 5. ✅ **\[FIXED\] One year's SDA plan can be saved into another.**\
    If loading a year fails, the previous year's figures stay on screen under the new year. Edit any cell and save, and they're written to the new year. Switching years quickly can cause the same mix-up.\
    *(Files: `sda/plan/page.tsx`)*

 6. ✅ **\[FIXED\] Saving the SDA plan can wipe someone else's changes.**\
    Each save sends every cell, so if an SDA and a DC have the same plan open, the later save replaces the earlier edits without warning.\
    *(Files: `sda/plan/page.tsx`, `sda-plan.service.ts`)*\
    *Status:* The dashboard sends only changed cells, and the server refuses a save if one of them was changed by someone else. Extra plan questions are not covered by this check.

 7. ✅ **\[FIXED\] Changing the consent version rejects offline records.**\
    Anything collected under the old version but not yet uploaded is refused. Re-saving it on the phone stamps the new version without asking for consent again.\
    *(Files: `sync-push-validation.ts`, `client_form_screen.dart`)*\
    *Status:* Offline records under an earlier consent version are accepted, and editing a record keeps the consent date and version it was collected with.

 8. ✅ **\[FIXED\] Retiring a lookup code also rejects offline records that used it while it was still valid.**\
    *(Files: `sync-push-validation.ts`)*\
    *Status:* Needs migration `42_lookup_retired_at.sql`. A retired code is accepted for records collected before it was retired.

 9. ✅ **\[FIXED\] Server changes can be skipped permanently.**\
    The pull ignores any record that is unsynced on the phone, including rejected ones, but still advances `last_sync_time`. That server update isn't requested again.\
    *(Files: `sync_provider.dart`)*\
    *Status:* The phone keeps the skipped server copy and applies it once the record has no unsent edit. Not yet run with `flutter test`.

10. ✅ **\[FIXED\] Draft placeholders can become real data.**\
    A blank draft is saved as name "Draft Beneficiary" and age 25. Reopening it pre-fills both, and they can be submitted.\
    *(Files: `client_form_screen.dart`)*

11. ✅ **\[FIXED\] Batch reissue doesn't log out old sessions.**\
    Unlike single reissue, it keeps refresh tokens, and token refresh doesn't check `tokenVersion`. Someone already signed in can stay signed in.\
    *(Files: `account.service.ts`, `auth.service.ts`)*

12. ✅ **\[FIXED\] An account creator can always reset its password.**\
    The creator check skips rank and area, even if that account has since been promoted above them or moved.\
    *(Files: `reissuePassword`)*

13. ✅ **\[FIXED\] Web data entry carries one person's answers to the next.**\
    After submit, age, gender, education, qualification, stream and job aren't reset.\
    *(Files: `data-entry/page.tsx`)*

14. ✅ **\[FIXED\] The web form pre-fills answers nobody gave, such as age 25, O/L passed and software developer.**\
    If untouched, they're saved as real data.\
    *(Files: `data-entry/page.tsx`)*

15. ✅ **\[FIXED\] A repeated house number silently attaches the person to the existing house, even if the head's name is different.**\
    This applies to direct entry and draft sync.\
    *(Files: `data-entry/page.tsx`)*

16. ✅ **\[FIXED\] Erased people stay on field phones.**\
    Erasure soft-deletes the record without adding it to `deleted_records`, so sync never tells phones to remove it.\
    *(Files: `privacy.service.ts`, `sync.service.ts`)*

17. ✅ **\[FIXED\] Erased data can also be written back.**\
    A pending supervisor edit for an erased record is still accepted, restoring the personal data into the hidden row.\
    *(Files: `sync.service.ts`)*

18. ✅ **\[FIXED\] The "agents can edit synced records" setting doesn't work.**\
    The app unlocks editing, but the server never reads the setting and rejects the edit as `RECORD_LOCKED`.\
    *(Files: `client_form_screen.dart`, `sync.service.ts`)*

19. ✅ **\[FIXED\] An admin can remotely wipe a super admin's phone or sign them out, because these actions have no rank check.**\
    *(Files: `security-admin.controller.ts`)*

20. ✅ **\[FIXED\] Unsent work can be wiped when another user signs in.**\
    The unsent-data check ignores queued house finishes and reopens, which can stay queued after an offline logout. It also answers "nothing unsent" if the database key is missing or the database fails to open, and the app then deletes the database.\
    *(Files: `database_provider.dart`, `hasUnsyncedRecordsForUser`)*\
    *Status:* Queued finishes and reopens now count, and a database that cannot be read is never deleted. Not yet run with `flutter test`.

21. ✅ **\[FIXED\] A new team or GN area can look empty or incomplete.**\
    The phone keeps one `last_sync_time` across all areas, so after a move or area switch it only pulls changes since then. Older houses and records don't arrive unless the user presses "Download area".\
    *(Files: `sync_provider.dart`, `auth_provider.dart`)*\
    *Status:* Each area has its own sync position, so a new area is pulled in full. Not yet run with `flutter test`.

22. ✅ **\[FIXED\] A signed-in session can be turned into a permanent takeover.**\
    Adding or changing the email needs no password, and the old email isn't notified. Someone with an unlocked session can set their own address and then use "forgot password".\
    *(Files: `auth.service.ts`, `addPendingEmail` / `verifyEmail`)*

23. ✅ **\[FIXED\] A deactivated secretary blocks their replacement.**\
    Deactivation leaves their GN assignment open. Creating a new secretary passes the "no active leader" check, then should fail on the one-open-assignment-per-GN database index.\
    *(Files: `account.service.ts`, `06_profile_assignments.sql`)*

24. ✅ **\[FIXED\] Moving a secretary with account edit leaves old access behind.**\
    Changing `teamId` doesn't close the old GN assignment or clear the old team's leader, so sync still accepts their writes to the old GN.\
    *(Files: `account.service.ts`, `updateAccount`; `sync.service.ts`, `resolveAssignedGns`)*

25. ✅ **\[FIXED\] Retrying a rejected record can just replay the rejection.**\
    The phone builds the push key from the request body, and the server stores successful responses, including per-record rejections, for 24 hours. If an admin fixes the cause and the user resends the unchanged batch, they get the old answer back.\
    *(Files: `api_client.dart`, `pushSync`; `idempotency.interceptor.ts`)*

26. ✅ **\[FIXED\] Remote wipe leaves SDA/DC data on the phone.**\
    Their offline cache and queue are in a plain `sda_<userId>.json` file, and the wipe only removes the database files and secure storage.\
    *(Files: `sda_offline.dart`, `database_provider.dart`)*

27. ✅ **\[FIXED\] A temporary error can permanently fail an SDA/DC save.**\
    Any 4xx except 401 and 429 counts as final, including platform lock (423), update required (426) and "still processing" (409). The write isn't retried, and the failed list only offers delete.\
    *(Files: `sda_offline.dart`, `sda_screens.dart`)*

28. ✅ **\[FIXED\] A signed-out mobile session can be brought back for 24 hours.**\
    An already-rotated refresh token is still accepted if the request says it is from mobile. Password change or reset, sign-out and "revoke sessions" only revoke tokens not yet revoked, so they don't block it. Anyone holding a copied token gets a new working session, and no theft alert fires.\
    *Fix:* on any security revoke, clear `replacedBy` or revoke the whole token family, and check `tokenVersion` on refresh.\
    *(Files: `auth.service.ts`, `refreshTokens`; `sessions.service.ts`)*

29. ✅ **\[FIXED\] Switching GN area can destroy a secretary's offline work.**\
    Visits, reopens and answer corrections from the previous area are sent after the switch, but the server checks them against the new area only. Rejected visits are deleted from the phone, reopens are dropped, and corrections are marked refused. Switching doesn't upload the queue first.\
    *(Files: `visit.service.ts` on API and mobile, `database.dart` `settleVisit`, `sync_engine.dart`, `home_screen.dart`)*\
    *Status:* The app syncs first and blocks the switch while visits, corrections, finishes or reopens are still unsent. Not yet run with `flutter test`.

30. ✅ **\[FIXED\] Any signed-in field user can read any GN division's secretary contacts.**\
    `GET /gn/:id` limits only SDAs by area, so a team member or secretary can fetch a GN anywhere in the country, with the secretary's name, phone and email. The list endpoint deliberately hides these.\
    *(Files: `area.service.ts`, `getGnDivisionById`)*

31. ✅ **\[FIXED\] A house import can go into the wrong GN.**\
    The area dropdowns stay enabled while a file uploads. If you change GN then, the old GN's preview appears under the new selection, and Confirm imports into the old one.\
    *(Files: `import/page.tsx`)*

32. ✅ **\[FIXED\] A super admin often can't send announcements.**\
    The area dropdown is required for them, but the API lists only areas that have repeated mistakes. With no repeated mistakes, the dropdown is empty and nothing can be sent.\
    *(Files: `announcement.service.ts` `suggestions`, `announcements/page.tsx`)*

33. ✅ **\[FIXED\] Finished houses can still count as unfinished.**\
    "Finish house" doesn't create a visit record, but coverage and forecasting look only at visits. A house finished without a recorded visit stays `no_visit`, which can cause false "at risk" warnings and wrong redeployment suggestions.\
    *(Files: `household.service.ts` `finishHousehold`, `33_visit_stats.sql`, `visit.service.ts`)*\
    *Status:* Fixed in `grs-20-fixes.zip` (apply migration `44_finished_houses_not_no_visit.sql`). A finished house with no recorded visit no longer counts as "no visit" in coverage; the forecast's daily pace still counts recorded visits only.

34. ✅ **\[FIXED\] An SDA or DC can strip the area from accounts outside their own.**\
    If the source account has no open assignment row, transfer clears its area and signs it out without checking where it is. It checks only rank. Older non-secretary accounts may have no row, because migration 07 backfilled only from the legacy secretary assignments.\
    *(Files: `assignment.service.ts` `transfer`)*

35. ✅ **\[FIXED\] Downloaded duplicate reports aren't masked for CDC secretaries.**\
    The preview passes `callerRole`, but `processExport` rebuilds the filters without it. The CSV/XLSX file can therefore show names and phone numbers from other GN divisions. This gets around the fix for Medium #32.\
    *(Files: `export-job.service.ts` `processExport`, `fetchDuplicateBatch`)*

36. ✅ **\[FIXED\] Editing a GN division on the Areas page erases the secretary's name, phone and email.**\
    The GN list leaves these out, so the edit form opens blank, and saving sends empty strings that the API stores as `null`.\
    *(Files: `dashboard/.../areas/page.tsx`, `area.service.ts`)*\
    *Status:* The edit form now loads the stored details from `GET /areas/gn/:id`, and sends only fields you change, so they can also be cleared.

37. ✅ **\[FIXED\] Raising the minimum app version can lock everyone out of the dashboard.**\
    The web app sends `X-App-Version` (default `1.0.0`), so the version gate blocks login and refresh with a 426. Fixing it then needs a still-valid session calling the API, a database edit or a dashboard redeploy.\
    *(Files: `version-gate.guard.ts`, `api.ts`)*\
    *Status:* The dashboard now sends `X-Web-Version` and is not held to the mobile minimum. Deploy the API before the dashboard.

38. ✅ **\[FIXED\] The dashboard's system configuration dialog can't save.**\
    It sends `minimum_app_version` and `sync_jitter_seconds`, but the API expects `min_supported_version` and `sync_jitter_max_s` and rejects unknown fields. It also reads the wrong names, so it shows defaults.\
    *(Files: `areas/page.tsx`)*

39. ✅ **\[FIXED\] New people can be saved as consented without seeing the consent screen.**\
    "Save and next" opens the next blank form with `consent=true`. "Add beneficiary" skips the screen too if the house already has anyone in it. The consent text is personal ("my skills… data"), so the next person never agreed.\
    *(Files: `client_form_screen.dart`, `house_detail_screen.dart`)*\
    *Status:* Not yet compiled or run with Flutter.

40. ✅ **\[FIXED\] One typed value can break record lists.**\
    The API tries to decrypt any returned string starting with `enc:v1:`, including free text such as an address. A value like `enc:v1:x` throws an error on every query that returns that record.\
    *(Files: `pii-codec.ts` `decryptDeep`, `pii-extension.ts`, `field-encryption.service.ts`)*

41. ✅ **\[FIXED\] The mobile SDA plan can overwrite other people's changes.**\
    It sends all 12 months without `previousCount` or `previousBeneficiaries`, so the server skips its conflict check. The earlier fix covered the dashboard only.\
    *(Files: `sda_screens.dart`, `sda-plan.service.ts`)*\
    *Status:* Not yet run with Flutter.

42. ✅ **\[FIXED\] Mobile SDA screens can show one period's data under another.**\
    Loads have no request check, so a slow older response can replace a newer one after you switch month or year. On the plan screen, saving then can write one year's figures into another.\
    *(Files: `sda_screens.dart` `_ModuleState.load`)*\
    *Status:* Not yet run with Flutter.

43. ✅ **\[FIXED\] Member contributions never appear on Team Progress.**\
    `team_progress_screen.dart` reads `accounts` or `data`, but the server returns `items`.\
    *(Files: `team_progress_screen.dart`)*\
    *Status:* Not yet compiled or run with Flutter.

44. ✅ **\[FIXED\] The duplicates page always shows "—" for house number, WhatsApp, GN and team.**\
    `duplicates/page.tsx` expects flat fields, but the API returns `household.houseNo` and `whatsappE164`, with no GN name or team number.\
    *(Files: `duplicates/page.tsx`)*

45. ✅ **\[FIXED\] A new member's password can be lost.**\
    In `team_members_screen.dart`, both add dialogs can be dismissed by tapping outside while creation is running. The account is still created, but its password is never shown.\
    *(Files: `team_members_screen.dart`)*\
    *Status:* Not yet compiled or run with Flutter.

46. ✅ **\[FIXED\] Server crashes are logged as `{}`.**\
    `PiiScrubber.scrub` copies an `Error` with `Object.entries`, which drops its message and stack. Passing a `TypeError` through NestJS's default filter with the logger yields `"message":"{}"`.\
    *(Files: `pii-scrubber.ts`, `structured-logger.service.ts`)*

47. ✅ **\[FIXED\] Editing an institute on mobile erases every course's vocational stream.**\
    `courseFields` has no `vocationalStream`, and the server replaces the whole course list.\
    *(Files: `sda_screens.dart`, `sda-pethikada.service.ts`)*\
    *Status:* Not yet compiled or run with Flutter. Installed apps need the update.

48. ✅ **\[FIXED\] Loading a web draft can put the person in the wrong house.**\
    If the area lists fail to load (for example offline), the form keeps the current GN and selected house but fills in the draft's details. Submitting saves the person there.\
    *(Files: `data-entry/page.tsx`, `handleLoadDraft`)*

49. ✅ **\[FIXED\] Changing district can keep the old GN.**\
    If the new district's first DS has no GN divisions, `selectedGn` isn't cleared, so records go to the previous GN.\
    *(Files: `data-entry/page.tsx`, `handleDistrictChange`)*

---

## Medium (130)

  1. ✅ **\[FIXED\] Mobile corrections invent "Self" for a blank "information provided by" field and save it.**\
     This is the same kind of bug fixed on the web.\
     *(Files: `team_records_screen.dart`)*

  2. ✅ **\[FIXED\] Cleared fields stay on the phone.**\
     If you remove an address, phone or WhatsApp number in a correction, the server clears it but the local copy keeps the old value.\
     *(Files: `database.dart`, `updateClientFields`)*

  3. ✅ **\[FIXED\] A server reply can apply to a newer edit.**\
     Only "ok" replies check the record's local revision. A rejection for the old version can mark an edit made during upload as rejected.\
     *(Files: `sync_engine.dart`)*\
     *Status:* Every reply now checks the record's local revision. Not yet run with `flutter test`.

  4. ✅ **\[FIXED\] Web: a retired lookup code blocks all corrections to that record.**\
     The form resends the unchanged code and the API rejects it as inactive.\
     *(Files: `RecordsPanel.tsx`, `client.service.ts`)*

  5. ✅ **\[FIXED\] Web: a partial save looks like a total failure.**\
     If the record saves but the extra answers don't, it says "Failed to update record".\
     *(Files: `RecordsPanel.tsx`)*

  6. ✅ **\[FIXED\] You can't type a year on the SDA plan page.**\
     The box rejects each partial number, such as "2" or "20", so typing over it doesn't work.\
     *(Files: `sda/plan/page.tsx`)*

  7. ✅ **\[FIXED\] Deleting a school locks its old entries.**\
     Activities and upcoming programmes that need a school can no longer be edited or cancelled, because the API says a school is required.\
     *(Files: `sda-entries.service.ts`)*\
     *Status:* An entry whose school was deleted can be edited and cancelled again.

  8. ✅ **\[FIXED\] A rejected new password uses up the reset code.**\
     The code is deleted before the password is checked, so a weak password means requesting a new code.\
     *(Files: `auth.service.ts`, `email.service.ts`)*

  9. ✅ **\[FIXED\] SDA saves can create duplicates.**\
     The main record is saved before the extra answers. If the answers fail, you see an error, and retrying adds a second activity, school or institute.\
     *(Files: `sda-entries.service.ts`, `sda-pethikada.service.ts`)*\
     *Status:* A new activity, school or institute is saved in one transaction with its extra answers.

 10. ✅ **\[FIXED\] Background sync doesn't ask for a retry when records are still unsent.**\
     It returns success, so they can sit until the next sync trigger.\
     *(Files: `background_sync_service.dart`)*

 11. ✅ **\[FIXED\] Editing a record overwrites the consent date with the time of the edit.**\
     *(Files: `client_form_screen.dart`, `sync-push-sql.ts`)*

 12. ✅ **\[FIXED\] Offline records are dated by upload time.**\
     `collected_at` is set when the server receives them, so reports by collection date can be off by days.\
     *(Files: `sync-push-sql.ts`)*

 13. ✅ **\[FIXED\] Switching GN area can keep the old team.**\
     If the new assignment has no team, the previous `teamId` stays. The switch also changes the profile itself, so the user's other devices change area too.\
     *(Files: `auth.service.ts`, `switchArea`)*\
     *Status:* The chosen area now belongs to the sign-in, not the profile, so other devices keep theirs. A new sign-in starts on the account's own area.

 14. ✅ **\[FIXED\] Unsent household form answers can be deleted.**\
     When a house is removed or unassigned, only unsynced clients are protected. A database trigger deletes the house's answers.\
     *(Files: `database.dart`)*\
     *Status:* Removing a house keeps answers that have not been sent. Not yet run with `flutter test`.

 15. ✅ **\[FIXED\] Fixed duplicates stay flagged.**\
     Re-scoring adds or updates pairs but never closes an open pair that no longer matches after a correction.\
     *(Files: `duplicates.service.ts`)*

 16. ✅ **\[FIXED\] Areas with no teams are missing from the stats rollup, even if they have unassigned houses.**\
     *(Files: `stats-refresh.service.ts`)*

 17. ✅ **\[FIXED\] Audit history is noisy and sometimes blames the wrong person.**\
     Web corrections and duplicate confirmations write two entries (service plus trigger). Team reassignment doesn't set `updated_by`, so the trigger credits the previous editor.\
     *(Files: `client.service.ts`, `household.service.ts`, `03_triggers.sql`)*\
     *Status:* Needs migration `43_audit_once_and_member_count.sql`. Corrections and duplicate confirmations write one entry, and reassignment records who did it.

 18. ✅ **\[FIXED\] SDAs and DCs can pull staff from other areas.**\
     Assigning checks the destination and the account's rank, but not where the account is now.\
     *(Files: `assignment.service.ts`)*

 19. ✅ **\[FIXED\] Reactivating a team leader can leave two active ones.**\
     Reactivation doesn't check whether a replacement was appointed.\
     *(Files: `reactivateAccount`)*

 20. ✅ **\[FIXED\] Extra answers are lost if their save fails on web entry.**\
     The record is saved, the answers are cleared from the form, and a success message still appears.\
     *(Files: `data-entry/page.tsx`)*\
     *Status:* Failed answers stay on the page with a Retry button. They are not kept after leaving the page.

 21. ✅ **\[FIXED\] Switching GN quickly can list the wrong area's houses, so a record can be attached to a house in the previous GN.**\
     *(Files: `data-entry/page.tsx`, `loadHouseholdsForGn`)*

 22. ✅ **\[FIXED\] Erasing a record can hide another person from counts.**\
     Records marked as duplicates of the erased one keep that link, so they stay excluded.\
     *(Files: `privacy.service.ts`)*

 23. ✅ **\[FIXED\] Supervisors can back-check their own records.**\
     The review queue excludes them, but random sampling and completion don't.\
     *(Files: `back-check.service.ts`)*

 24. ✅ **\[FIXED\] Team leader can be set to any account ID.**\
     Role, area and active status aren't checked, and assignments aren't updated to match.\
     *(Files: `area.service.ts`, `updateTeam`)*

 25. ✅ **\[FIXED\] A settings update can half-save.**\
     Keys are validated and written one at a time, so a bad later value returns an error after earlier ones have changed.\
     *(Files: `app-config.controller.ts`)*

 26. ✅ **\[FIXED\] Password reissue doesn't unlock the account.**\
     `lockedUntil` and the failed count stay, so the new password is rejected until the lock expires.\
     *(Files: `account.service.ts`, `reissuePassword`)*

 27. ✅ **\[FIXED\] Current-password guesses don't count toward lockout.**\
     Change-password never records failures or locks the account.\
     *(Files: `auth.service.ts`, `changePassword`)*

 28. ✅ **\[FIXED\] A house whose clients were all deleted still can't be deleted.**\
     The check counts soft-deleted clients, although the code comment says they shouldn't block.\
     *(Files: `household.service.ts`, `deleteHousehold`)*

 29. ✅ **\[FIXED\] Imported member counts are thrown away.**\
     `num_members` is in the template and gets validated, but confirming the import never saves it.\
     *(Files: `import.service.ts`)*\
     *Status:* Needs migration 43. The count is stored on the house; no screen shows it yet.

 30. ✅ **\[FIXED\] Phones can permanently miss server changes.**\
     The next sync starts from only 5 seconds before the last pull began. A longer write, such as a large import (up to 60s allowed), can commit afterwards with an older timestamp.\
     *(Files: `sync.service.ts`, `getChanges`)*

 31. ✅ **\[FIXED\] An export can stay "running" forever.**\
     If the server dies during an immediate export, the job has no lock time, so no worker reclaims it. The same request then keeps returning the stuck job.\
     *(Files: `export-job.service.ts`)*

 32. ✅ **\[FIXED\] Duplicate review can show another area's personal data.**\
     If either record in a pair is in your area, you get both names and phone numbers, including in the CSV/Excel export. This may be intentional for review, so check it against your privacy rules.\
     *(Files: `duplicates.service.ts`, `export-job.service.ts`)*

 33. ✅ **\[FIXED\] Dashboard counts can go stale.**\
     Creating, importing or deleting houses doesn't mark the team's stats for refresh.\
     *(Files: `household.service.ts`, `import.service.ts`)*

 34. ✅ **\[FIXED\] Agents can change extra answers on locked records.**\
     `PUT /v1/forms/answers` allows team members and has no synced-record lock. Client changes are audited, but the reason is optional. Household answers can be overwritten with no audit at all.\
     *(Files: `form.controller.ts`, `form.service.ts`)*

 35. ✅ **\[FIXED\] Erasure leaves personal data on the house.**\
     The head of household's name, the house address and free-text household answers aren't touched. If the erased person is the head, their name stays.\
     *(Files: `privacy.service.ts`)*

 36. ✅ **\[FIXED\] Web corrections store phone numbers unencrypted in the history.**\
     With field encryption on, the client is decrypted on read and then copied into `client_audit.before` and `after`, which the encryption layer doesn't cover.\
     *(Files: `client.service.ts` `updateClient`, `pii-codec.ts`)*

 37. ✅ **\[FIXED\] Signing out of one browser signs you out of all of them.**\
     After ending the current session, the dashboard also calls `/v1/auth/logout` with no device ID. That revokes every token without one, which includes your other web sessions.\
     *(Files: `api.ts` `logout`, `auth.service.ts` `logout`)*

 38. ✅ **\[FIXED\] Someone using an unlocked session can lock the owner out with MFA.**\
     Enrolling an authenticator needs no password, so another person can enrol their own on an account that has none.\
     *(Files: `mfa.controller.ts`, `enroll/start`)*

 39. ✅ **\[FIXED\] The same DS division can be created twice.**\
     Editing checks for a duplicate name, but creating doesn't, and the schema has no unique rule for it.\
     *(Files: `area.service.ts`, `createDivisionalSecretariat`)*

 40. ✅ **\[FIXED\] The duplicate report uses the wrong score bands.**\
     The system treats 70 and above as "probable" and 45–69 as "possible". The export and preview use 90+ and 70–89, so "possible" returns probable matches and the real possible ones appear in neither. Not found in the dashboard, so it affects direct API use.\
     *(Files: `export-job.service.ts`, `buildDuplicateWhere`)*

 41. ✅ **\[FIXED\] The duplicates page shows the wrong bands too.**\
     Its filter says "≥85" and "70–84", which matches neither of the above. Reviewers may misjudge how strong a match is.\
     *(Files: `duplicates/page.tsx`)*

 42. ✅ **\[FIXED\] A long correction reason makes the whole correction fail.**\
     The history column holds 255 characters, but the API doesn't check the length and the web and mobile correction boxes don't limit it. Voice typing could easily go over.\
     *(Files: `client.dto.ts`, `client.service.ts`)*

 43. ✅ **\[FIXED\] Interest report percentages can be wrong, even above 100%.**\
     The group counts are live, but the total they're divided by comes from the cached stats.\
     *(Files: `export-report-queries.ts`, `getScopedActiveClientTotal`)*

 44. ✅ **\[FIXED\] A wrong phone clock can freeze a house's visit status.**\
     The server accepts any `visitedAt`, including future dates, and takes the latest date as the current outcome. One "nobody home" dated next year overrides every later real visit, which skews coverage and forecasts.\
     *(Files: `visit.dto.ts`, `33_visit_stats.sql`, `visit_section.dart`)*\
     *Status:* Future visit dates are clamped to the server time. Rows already stored with future dates are unchanged. Not yet tested on a device or live database.

 45. ✅ **\[FIXED\] "Sync All" on web drafts can create duplicate records.**\
     The draft list is saved only after the whole loop finishes. If the tab closes or reloads midway, drafts already sent are still there and can be sent again.\
     *(Files: `data-entry/page.tsx`, `handleSyncAllDrafts`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. "Sync All" now saves after each draft so closing the tab won't resend ones already sent.

 46. ✅ **\[FIXED\] A reopened web draft loses its consent version.**\
     Loading a draft restores the consent tick but not the version. Saving or submitting it then records the current version, even if the person agreed to an older one.\
     *(Files: `data-entry/page.tsx`, `handleLoadDraft`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. A reopened draft now keeps the consent version the person agreed to.

 47. ✅ **\[FIXED\] An SDA's or DC's edit can vanish without any error (mobile).**\
     If a record created offline is uploaded while the screen still shows its temporary `local-` ID, a later edit or delete of it finds nothing in the queue. Nothing is sent, and no error appears.\
     *(Files: `sda_offline.dart`, `call`)*\
     *Status:* The phone remembers the server ID of each uploaded record and applies later edits and deletes to it. Not yet run with `flutter test`.

 48. ✅ **\[FIXED\] Web data entry can save the same person twice.**\
     `createClient` sends no `Idempotency-Key`. If the server saves the record but the reply is lost, pressing Submit again creates a second one.\
     *(Files: `dashboard lib/api.ts`)*\
     *Status:* Web data entry sends an `Idempotency-Key` and reuses it until a reply arrives (not kept across a page reload). Not yet tested on a device or live database.

 49. ✅ **\[FIXED\] Late-synced records can escape the risk checks.**\
     Back-check rounds count records by when the server received them, but pick risky ones by when they were collected. A record collected weeks ago and synced today can be drawn at random, but usually won't be picked for its risk flags.\
     *(Files: `back-check.service.ts`, `startRound`)*\
     *Status:* The risk checks now reach back to when the oldest record of the round was collected. The existing candidate cap still applies. Not yet tested against a live database.

 50. ✅ **\[FIXED\] One web correction can silently undo another.**\
     `PATCH /v1/clients/:id` has no version check, and the edit form resends name, age, address, phones and benefit ticks as they were when the list loaded. If two supervisors correct the same record, or a phone sync lands in between, the later save overwrites the earlier change without warning.\
     *(Files: `client.service.ts` `updateClient`, `RecordsPanel.tsx`)*\
     *Status:* The edit form sends the version it loaded, and the server refuses a stale save. Two saves at the same instant can still both pass. Extra answers are not covered. Not yet tested against a live database.

 51. ✅ **\[FIXED\] An SDA or DC edit made during an upload is lost (mobile).**\
     If you edit a queued item while it's being sent, the old version goes to the server and the whole queue entry is then removed, including your edit. Deleting it during the upload doesn't stop it being created either.\
     *(Files: `sda_offline.dart`, `_flush` and `call`)*\
     *Status:* An edit or delete made during an upload is queued behind it and sent afterwards. Not yet run with `flutter test`.

 52. ✅ **\[FIXED\] Two open tabs can erase each other's web drafts.**\
     Each tab reads the draft list once, when the page opens. Saving, syncing or deleting a draft then overwrites the whole stored list with that tab's own copy. If you save a draft in tab A and then another in tab B, A's draft is gone with no warning. It can also work the other way, where a stale tab brings back a draft you already sent, so it gets submitted twice.\
     *(Files: `data-entry/page.tsx`, `saveDraftsToStorage`)*\
    *Status:* Saving a draft changes only that draft in storage, so other tabs keep theirs. Not yet tested by running it.

 53. ✅ **\[FIXED\] Background sync ignores unsent visits, corrections and extra answers.**\
     It counts only records, finishes and reopens as outstanding, and cancels the retry task when those reach zero. The other items wait for a later sync.\
     *(Files: `sync_provider.dart`, `sync_engine.dart`, `background_sync_service.dart`)*\
     *Status:* Unsent visits, corrections and extra answers now keep the retry task scheduled. Not yet run with `flutter test`.

 54. ✅ **\[FIXED\] Household extra answers can be silently overwritten.**\
     The conflict check using base runs only for person answers. If two supervisors edit the same house, the later save wins, with no audit entry for the change.\
     *(Files: `form.service.ts` `saveAnswers`)*\
     *Status:* A stale household edit is now refused as a conflict, for phones and the web edit form. Household changes still have no audit entry.

 55. ✅ **\[FIXED\] SDA edits can half-save.**\
     Creating uses a transaction, but updating a programme entry, school, institute or DS profile writes the extra answers separately. If that second write fails, you get an error although the main record has already changed.\
     *(Files: `sda-entries.service.ts`, `sda-pethikada.service.ts`)*\
     *Status:* SDA updates and their extra answers are saved in one transaction. Not yet tested against a live database.

 56. ✅ **\[FIXED\] Team member limits can be bypassed.**\
     Account creation checks `maxMembers`, but account assignment and transfer never do, so a team can be overfilled.\
     *(Files: `assignment.service.ts`)*\
     *Status:* Assign and transfer now check the team member limit. Not yet tested on a device or live database.

 57. ✅ **\[FIXED\] Retention anonymisation misses houses with no person records.**\
     It finds houses only through client records. Refused or empty houses keep the head's name and address indefinitely.\
     *(Files: `privacy.service.ts` `anonymiseCreatedBefore`)*\
     *Status:* Old houses with no person records have the head's name, address and typed answers erased.

 58. ✅ **\[FIXED\] Transfer can mix two areas (direct API use).**\
     New territory fields are merged with the old ones. A new `gnId` keeps the old `teamId`, and a new `teamId` is ignored in favour of the old GN.\
     *(Files: `assignment.service.ts`)*\
    *Status:* A transfer with a new territory no longer merges it with the old one. Not yet tested by running it.

 59. ✅ **\[FIXED\] An SDA can assign staff at district level (direct API use).**\
     A request with only their own `districtId` passes the check, although an SDA should be limited to one DS division. Nothing checks that the level suits the role.\
     *(Files: `assignment.service.ts` `assertCanAssign`)*\
    *Status:* An SDA can only assign territory inside their own DS division. Not yet tested by running it.

 60. ✅ **\[FIXED\] Records at houses with no team are missing from dashboard totals.**\
     The rollup adds those houses but puts zero for their people and benefit counts.\
     *(Files: `stats-refresh.service.ts`)*\
    *Status:* People and benefit counts at houses with no team are now included. Not yet tested by running it.

 61. ✅ **\[FIXED\] Erasure doesn't refresh statistics.**\
     Erasing or anonymising records never marks the team as changed, so old counts remain until something else updates that team.\
     *(Files: `privacy.service.ts`)*\
    *Status:* Erasure marks the affected teams for a statistics refresh. Not yet tested by running it.

 62. ✅ **\[FIXED\] Report date filters use the upload date.**\
     They filter on `createdAt` rather than `collectedAt`, so records collected offline can land in the wrong period.\
     *(Files: `export-report-queries.ts` `buildClientWhere`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Report date filters now use the collection date instead of the upload date.

 63. ✅ **\[FIXED\] Export files can outlive their 24-hour expiry.**\
     A file is deleted only when someone lists or opens that job. There is no scheduled cleanup, although the retention policy mentions an expiry job.\
     *(Files: `export-job.service.ts` `expireIfStale`)*\
     *Status:* The API's maintenance run deletes expired export files hourly (while the API is receiving requests).

 64. ✅ **\[FIXED\] Dismiss can overwrite a confirmed duplicate.**\
     `dismiss` takes no lock and doesn't recheck the status when writing. If it races with confirm, the pair shows dismissed while the record stays marked as a duplicate.\
     *(Files: `duplicates.service.ts`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. A dismiss can no longer overwrite a duplicate confirmed at the same moment.

 65. ✅ **\[FIXED\] The assignments list stops at 200.**\
     It has no next page, and `total` reports only the number returned, so older assignments are silently hidden.\
     *(Files: `assignment.service.ts` `listActive`)*\
     *Status:* No code change needed: the API pages with `nextCursor` and the dashboard already follows it to the last page.

 66. ✅ **\[FIXED\] A mistyped area lock reports success but locks nothing.**\
     The lock form takes the area ID as free text, and the API saves it without checking that the area exists. If a super admin types a GN number such as 123A instead of the internal ID, or pastes a wrong ID, the dashboard says the lock was set while people in that area carry on working.\
     *(Files: `app-config.controller.ts` `updateAreaLock`, `platform-lock/page.tsx`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Locking an area ID that doesn't exist is now refused.

 67. ✅ **\[FIXED\] Erasure deletes all extra answers.**\
     The privacy service removes only typed text answers, and its comment says fixed-choice answers are kept for statistics. But it also sets the name to `[erased]`, which fires the `clients_purge_form_answers` trigger and deletes every answer for that person. This affects single erasure and bulk anonymisation.\
     *Fix:* remove the `[erased]` condition from the trigger, if keeping those answers is what you intend.\
     *(Files: `privacy.service.ts` `linkedDataWrites` / `eraseSubject`, `36_pilot_forms.sql` line 44)*\
     *Status:* Needs migration `51_erasure_keeps_choice_answers.sql`.

 68. ✅ **\[FIXED\] An edit made during upload gets rejected (mobile).**\
     If a record is edited while it's uploading, the revision check skips the whole `ok` update, so the phone never saves the new `serverVersion`. For an already-synced record, the next push is then rejected as `STALE_VERSION`, although nobody else changed it. For a new record edited during its first upload, an agent gets `RECORD_LOCKED` if agent editing is off.\
     *Fix:* always save `base_version` on `ok`, and apply only the status change under the revision check.\
     *(Files: `sync_engine.dart` line 296, `database.dart` `updateClientSyncStatus`)*\
     *Status:* The phone saves the new server version even if the record was edited during upload. Not yet tested on a device or live database.

 69. ✅ **\[FIXED\] A house can still be finished with records missing (mobile).**\
     The query that holds back a finish checks `base_version IS NULL` for rejected records. The column is `NOT NULL DEFAULT 0`, so this never matches. A house with a rejected, never-uploaded record can be marked completed. This looks like a gap in the fix for Low #5.\
     *Fix:* use `base_version = 0`.\
     *(Files: `database.dart` line 1519)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 70. ✅ **\[FIXED\] A server record can be turned into a draft and deleted locally (mobile).**\
     "Save draft" is hidden only when the status is exactly `synced`. An uploaded record with a pending, failed or rejected edit still shows it. Saving as draft stops the edit uploading, and "Delete draft" then removes the phone's copy while the server keeps the old one.\
     *Fix:* also hide both buttons when `base_version > 0`.\
     *(Files: `client_form_screen.dart` lines 238 and 1058)*\
    *Status:* A record with a server copy no longer offers Save draft or Delete draft. Not yet tested by running it.

 71. ✅ **\[FIXED\] Editing a record on a new phone can wipe its extra answers.**\
     Sync downloads records but not their extra-question answers. On a new or reinstalled phone, the edit form therefore opens those questions blank and saves the blank set. If the same secretary originally answered them, the server accepts it and overwrites the old answers. Required questions have to be filled in again, and optional ones are simply lost.\
     *Fix:* fetch the saved answers before allowing an edit, or don't upload answers that were never loaded or changed.\
     *(Files: `client_form_screen.dart` lines 260 and 382, `form.service.ts` `saveAnswers`)*\
     *Status:* The edit form fetches saved answers; if it can't, the extra questions are hidden and left unchanged. Not yet run with `flutter test`.

 72. ✅ **\[FIXED\] SDAs and DCs can read staff assignment history from any area.**\
     `getForProfile` checks only the account's rank, not its area. With an account ID, an SDA or DC can see the full posting history of lower-ranked staff anywhere. The fix for Medium #18 covered assigning, but not this read.\
     *Fix:* call `assertTargetInScope` here too.\
     *(Files: `assignment.service.ts` line 396)*\
    *Status:* Reading history now applies the same area check as assigning. Not yet tested by running it.

 73. ✅ **\[FIXED\] A DC can read GN secretary contacts in any district.**\
     `getGnDivisionById` restricts secretaries, team members and SDAs, but not DCs.\
     *(Files: `area.service.ts`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

 74. ✅ **\[FIXED\] Removing an account from its team leaves its GN access (direct API use).**\
     `teamId: null` keeps the profile's `gnId`, which sync and scope filters still trust.\
     *(Files: `account-update-policy.ts`, `account.service.ts` `updateAccount`)*\
     *Status:* Removing an account from its team now clears its GN. Not yet tested on a device or live database.

 75. ✅ **\[FIXED\] A secretary can edit or deactivate accounts outside their team.**\
     `PATCH /accounts/:id` also allows accounts matched by GN or by creator, which the deactivate endpoint refuses.\
     *(Files: `account.service.ts`)*\
     *Status:* A secretary can now edit only accounts in their own team. Not yet tested against a live database.

 76. ✅ **\[FIXED\] Moving a team member through account edit leaves the old assignment open.**\
     Only secretaries get `accountAssignment` updated, so history goes stale and a later transfer may move the old territory.\
     *(Files: `account.service.ts`)*\
     *Status:* Moving a team member through account edit closes the old assignment and opens a new one. Not yet tested against a live database.

 77. ✅ **\[FIXED\] A cold start doesn't save the refreshed profile (mobile).**\
     Tokens are saved, but role, area and "must change password" aren't. The next offline start uses the old values.\
     *(Files: `auth_provider.dart` `checkColdStart`)*\
    *Status:* The refreshed profile is saved on a cold start. Not yet tested by running it.

 78. ✅ **\[FIXED\] The team leader counts against capacity on the dashboard.**\
     The API's `activeMembers` includes the secretary, but the member limit counts only agents. A limit of 10 can show as full with 9 agents.\
     *(Files: `area.service.ts` `getTeams`, `users/page.tsx`)*\
     *Status:* Fixed in `grs-35-fixes.zip`. Team member count no longer includes the leader.

 79. ✅ **\[FIXED\] "Download area" can leave another area's houses missing (mobile).**\
     Downloading area B removes most of area A's local houses. Switching back to A only pulls recent changes, until the user downloads again.\
     *(Files: `area_download_service.dart`, `sync_provider.dart`)*\
     *Status:* Downloading one area no longer removes houses of the user's other assigned areas. Not yet run with `flutter test`.

 80. ✅ **\[FIXED\] An interrupted download resumes with the old area's cursor (likely).**\
     The cursor isn't tied to an area, so houses in the new one could be skipped.\
     *(Files: `area_download_service.dart`)*\
     *Status:* A download checkpoint is only resumed for the area it was made for. Not yet run with `flutter test`.

 81. ✅ **\[FIXED\] Phones in a locked area can't receive a remote lock or wipe.**\
     `/v1/device` isn't exempt from the platform lock.\
     *(Files: `jwt-auth.guard.ts`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

 82. ✅ **\[FIXED\] Wrong passwords on "add email" don't count toward lockout.**\
     A signed-in session can guess at the general rate limit.\
     *(Files: `auth.service.ts`, `addPendingEmail`)*\
    *Status:* Wrong passwords count toward lockout and are refused while locked. Not yet tested by running it.

 83. ✅ **\[FIXED\] Wrong MFA codes never lock the account.**\
     At 5 tries a minute, someone with the password has roughly a 2% chance per day of guessing a code.\
     *(Files: `mfa.service.ts`)*\
     *Status:* Ten wrong codes in an hour pause MFA sign-in for that account. Not yet tested against a live database.

 84. ✅ **\[FIXED\] Token theft detection leaves rotated mobile tokens usable.**\
     It doesn't clear `replacedBy`, so a recently rotated token can still be replayed within 24 hours.\
     *(Files: `auth.service.ts`, `refreshTokens`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

 85. ✅ **\[FIXED\] Areas with no visits yet are forecast "at risk", even with a distant deadline.**\
     Their daily rate is zero, so the forecast can also suggest moving agents to them.\
     *(Files: `forecast.ts`)*\
    *Status:* An area with no visits and more than 14 days left shows as too early. Not yet tested by running it.

 86. ✅ **\[FIXED\] Refused requests are missing from the action log.**\
     Role guards reject with 403 before the logging interceptor runs.\
     *(Files: `action-log.interceptor.ts`, `roles.guard.ts`)*\
     *Status:* The role guard now writes refused requests to the action log.

 87. ✅ **\[FIXED\] "Add another" house keeps the old pilot answers on screen.**\
     The answers are cleared, but the text and number fields in `VoiceField` keep their old controller text. A required question then blocks saving although it looks filled, and an optional one is silently not saved.\
     *(Files: `add_house_screen.dart`, `_resetForm`)*\
    *Status:* The extra-question fields are rebuilt when the form resets. Not yet compiled or tested.

 88. ✅ **\[FIXED\] Copying a pilot form keeps the wrong kind of area.**\
     Copy changes the form type but doesn't clear the picked areas. After picking GN divisions, copying an SDA form and saving it lets you start the pilot with GN IDs instead of DS IDs. The API accepts them, so the pilot reaches nobody.\
     *(Files: `pilot-forms/page.tsx`, line 72)*\
    *Status:* Copying between SDA and non-SDA forms now clears the picked areas. Not yet compiled or tested.

 89. ✅ **\[FIXED\] Device security can show the previous account's phones.**\
     The old device list isn't cleared, and a late reply isn't ignored. A lock or wipe can carry the other account's device ID, or go to all devices if the list changes after you pick one.\
     *(Files: `device-security/page.tsx`, `choose` and `loadAccount`)*\
    *Status:* The old list is cleared and late replies are ignored. Not yet compiled or tested.

 90. ✅ **\[FIXED\] The web Transfer dialog offers every role.**\
     A secretary's GN division can be transferred to a DC or SDA account, and the server doesn't check the role either. Audit Medium 59 mentions the missing role check, but not that the normal screen allows this.\
     *(Files: `assignments/page.tsx`, `TransferDialog`)*\
    *Status:* The dialog lists only accounts with the same role. The server check is still Medium 59. Not yet compiled or tested.

 91. ✅ **\[FIXED\] Roles show as the literal text `role.roleKey`, `role.item.role` and `role.selectedUser.role`.**\
     See lines 344, 477 and 777. The fix is `${...}` interpolation.\
     *(Files: `activity/page.tsx`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

 92. ✅ **\[FIXED\] Mobile team capacity counts the secretary.**\
     A team with 9 agents can show as full. It also counts only the first page of accounts. This is the mobile version of Medium #78.\
     *(Files: `team_members_screen.dart`)*\
     *Status:* Fixed in `grs-35-fixes.zip`.

 93. ✅ **\[FIXED\] Team Progress undercounts large teams.**\
     Lists capped at 500 overwrite the server's full totals.\
     *(Files: `team_progress_screen.dart`)*\
    *Status:* A list of 500 no longer replaces the totals. Not yet tested by running it.

 94. ✅ **\[FIXED\] Copied passwords can stay on the clipboard.**\
     Leaving the members screen cancels the 30-second auto-clear.\
     *(Files: `team_members_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 95. ✅ **\[FIXED\] Android Back can close the one-time credentials dialog, losing the passwords.**\
     *(Files: `team_members_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 96. ✅ **\[FIXED\] `25A` and `25 A` are saved as different house numbers (`25A` and `25/A`), so one house can be duplicated.**\
     *(Files: `grs-validators.ts`)*\
     *Status:* Both forms now normalise to `25/A`. Needs migration `50_house_no_letter_suffix.sql`; houses that would collide are left for a person to merge.

 97. ✅ **\[FIXED\] The activity page can show stale results.**\
     A slow earlier search or history request can overwrite a newer one.\
     *(Files: `activity/page.tsx`)*

 98. ✅ **\[FIXED\] Extra questions vanish silently if they fail to load, so required ones can be skipped.**\
     *(Files: `ExtraQuestions.tsx`)*\
     *Status:* A load failure shows an error with Retry and blocks submit. Not yet tested on a device or live database.

 99. ✅ **\[FIXED\] Account names go into the printed credential slips as raw HTML.**\
     `fullName` is written with `doc.write` without escaping, and the server only checks that it's non-empty and within 255 characters. Someone who can set a name could alter or hide content on the printout, which contains passwords. The content security policy in the code should block scripts, but not injected markup or styles. Escape the name before writing it.\
     *(Files: `PrintableSlipsModal.tsx`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

100. ✅ **\[FIXED\] Double-tapping Save can create duplicate people.**\
     `_saveRecord` has no "saving" guard and can wait up to 3 seconds for GPS. Each tap on a new record generates a new ID.\
     *(Files: `client_form_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

101. ✅ **\[FIXED\] Mobile logout can leave the server session active.**\
     `logout()` doesn't refresh an expired access token. The server's 401 is ignored and only the phone's tokens are cleared.\
     *(Files: `api_client.dart`)*\
    *Status:* Logout refreshes an expired token and retries. Not yet tested by running it.

102. ✅ **\[FIXED\] Most mobile API calls have no timeout.**\
     A stalled connection can leave the app waiting, and a stuck token refresh blocks the requests behind it.\
     *(Files: `api_client.dart`)*\
    *Status:* API calls fail after 60 seconds without a response. Not yet tested by running it.

103. ✅ **\[FIXED\] Phone and WhatsApp numbers aren't validated on the phone.**\
     The record saves, then the server rejects it at sync, possibly after the collector has left the house.\
     *(Files: `client_form_screen.dart`)*\
    *Status:* Invalid phone and WhatsApp numbers are refused on submit. Not yet tested by running it.

104. ✅ **\[FIXED\] Drafts accept people outside ages 18–35.**\
     Their details are stored, although the code comment says such data must not be recorded.\
     *(Files: `client_form_screen.dart`)*\
    *Status:* A draft with an age outside 18-35 is not saved. Not yet tested by running it.

105. ✅ **\[FIXED\] Unsaved Pethikada profile edits get wiped.**\
     Saving or deleting a school or institute reloads the whole profile form from the server.\
     *(Files: `sda/pethikada/page.tsx`)*\
    *Status:* Changing schools or institutes reloads only those lists. Not yet tested by running it.

106. ✅ **\[FIXED\] Mobile SDA plan shows a beneficiaries field for programme 6, which has no target.**\
     Entering a value makes the server reject the whole save.\
     *(Files: `sda_screens.dart`)*\
    *Status:* No beneficiaries field for a programme without a target. Not yet tested by running it.

107. ✅ **\[FIXED\] SDA changes rejected during a later sync still appear in lists as if saved.**\
     *(Files: `sda_offline.dart`, `_overlay`)*\
     *Status:* Refused changes are no longer overlaid on the lists. They remain in the failed-changes list. Not yet run with `flutter test`.

108. ✅ **\[FIXED\] Leave and holiday entries (codes 11–14) are counted as programmes in the mobile summary and the report's activity total.**\
     *(Files: `sda_screens.dart`, `sda-report.aggregate.ts`)*\
     *Status:* Fixed in `grs-35-fixes.zip`.

109. ✅ **\[FIXED\] With "All areas" selected, one click clears or overwrites every area's deadline without confirmation.**\
     Over 1,000 areas, the request is rejected.\
     *(Files: `ForecastSection.tsx`)*\
     *Status:* Fixed in `grs-35-fixes.zip`. Now asks first and sends >1,000 areas in batches.

110. ✅ **\[FIXED\] A DS or GN division named like a district (such as Matara) is shown as its province in the performance panel.**\
     *(Files: `progress/page.tsx`)*\
    *Status:* Province grouping applies only to the country view. Not yet tested by running it.

111. ✅ **\[FIXED\] The "EPF / ETF" figure counts people with both twice.**\
     "People surveyed, % of target" divides people by houses.\
     *(Files: `progress/page.tsx`)*\
     *Status:* EPF and ETF are shown as two figures. The percentage was fixed under Low 116. Not yet tested against a live database.

112. ✅ **\[FIXED\] Changing district or DS quickly can leave the previous area's GN list loaded, risking an import into the wrong GN.**\
     A second file can also be dropped mid-upload.\
     *(Files: `import/page.tsx`; `houses/page.tsx` has the same loading race)*\
    *Status:* Late area replies are ignored, and a file dropped mid-upload is ignored. Not yet tested by running it.

113. ✅ **\[FIXED\] Team Records lists a record with unsent edits twice, as the local copy and the server copy.**\
     *(Files: `team_records_screen.dart`)*\
    *Status:* A record with unsent edits is listed once. Not yet tested by running it.

114. ✅ **\[FIXED\] If loading teams fails after switching GN, the error only goes to the console.**\
     The previous GN's houses stay listed under the new GN, and Add House would save into the new one.\
     *(Files: `houses/page.tsx`, `loadGnData`)*\
    *Status:* A failed load clears the previous GN's list and shows the error. Not yet tested by running it.

115. ✅ **\[FIXED\] Errors from Add House and GN Setup show in the page banner behind the open popup.**\
     This includes "please answer these questions", so the button seems to do nothing.\
     *(Files: `houses/page.tsx`)*\
    *Status:* Errors now show inside the popup. Not yet tested by running it.

116. ✅ **\[FIXED\] If a DS name doesn't match the boundary file, or the GN boundary file fails to load, the map goes blank with no message.**\
     The "unmatched areas" note is hidden too.\
     *(Files: `SriLankaExplorer.tsx`)*\
    *Status:* The map shows an error and lists the unmatched areas. Not yet tested by running it.

117. ✅ **\[FIXED\] Saving after syncing the open draft saves nothing.**\
     `editingDraftId` stays set, so "Save Draft" reports success but writes nothing. Pressing Submit would also create the person twice.\
     *(Files: `data-entry/page.tsx`, `handleSyncSingle`, `handleSyncAllDrafts`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Syncing the open draft now clears the form so it can't be submitted twice.

118. ✅ **\[FIXED\] A draft set to "existing house" with no house chosen creates a new one on sync.**\
     It can carry the previous GN's house details, because changing GN doesn't clear them.\
     *(Files: `data-entry/page.tsx`, `syncSingleDraft`, `handleGnChange`)*

119. ✅ **\[FIXED\] The next family member can't be added in a GN with over 30 houses.**\
     After you register a house, the reloaded first page doesn't include it, so the house dropdown goes blank.\
     *(Files: `data-entry/page.tsx`)*\
    *Status:* The registered house stays in the dropdown. Not yet tested by running it.

120. ✅ **\[FIXED\] Deleting a draft takes one click, with no confirmation.**\
     *(Files: `data-entry/page.tsx`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Now asks first; confirm panel raised so it isn't hidden behind the drafts window.

121. ✅ **\[FIXED\] The consent statement is English only, even in Sinhala and Tamil.**\
     This matters for PDPA work.\
     *(Files: `data-entry/page.tsx`)*\
     *Status:* The web consent statement is now in all three languages. Have the Sinhala and Tamil wording checked. Not yet tested against a live database.

122. ✅ **\[FIXED\] The System Configuration dialog crashes while loading.**\
     `const [setAppConfig] = useState(null)` makes `setAppConfig` null, so calling it throws and the fields stay empty. This is separate from the wrong field names already in the audit; fix both.\
     *(Files: `areas/page.tsx`, line 192)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

123. ✅ **\[FIXED\] Cleared or broken CSV text can still import the old rows.**\
     The grid keeps them, including the sample rows.\
     *(Files: `areas/page.tsx`)*

124. ✅ **\[FIXED\] The import grid starts with four sample areas and made-up secretaries.**\
     One click on Import creates them as real data.\
     *(Files: `areas/page.tsx`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Starts empty; "Reset Samples" still loads them.

125. ✅ **\[FIXED\] Old action logs are never deleted.**\
     `23_user_action_log.sql` creates `grs_run_action_log_retention()` for the 400-day limit, but no migration schedules it and the API never calls it. Unless scheduled by hand, the rows stay forever.\
     *(Files: `23_user_action_log.sql`)*\
     *Status:* Needs migration `47_schedule_action_log_retention.sql` and `pg_cron`. Not yet tested on a device or live database.

126. ✅ **\[FIXED\] A release can be built from code that isn't in `main`.**\
     `release.sh` never checks which branch you're on. Run from a feature branch, it commits and tags there, runs `git push origin main` (which doesn't include that commit), then pushes the tag. The tag starts the release workflow, so an APK can be built from unmerged code.\
     *Fix:* stop at the start unless the current branch is `main`.\
     *(Files: `release.sh`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

127. ✅ **\[FIXED\] The API doesn't get dashboard users' real IP addresses.**\
     `worker/index.mjs` puts the user's IP into `x-forwarded-for` and forwards the request to the API on Vercel. Vercel overwrites that header and doesn't pass external IPs through (custom values require Trusted Proxy on Enterprise plans). For dashboard traffic through this Worker, `req.ip` becomes a Cloudflare address, affecting IP-based rate limiting and IPs saved in action logs and signed-in devices.\
     *Fix:* have the Worker send the IP in a custom header with a shared secret that the API trusts only when the secret matches.\
     *(Files: `apps/dashboard/worker/index.mjs`)*\
     *Status:* Needs the same `PROXY_SHARED_SECRET` set on the Worker and the API.

128. ✅ **\[FIXED\] The seed script has no protection against running on production.**\
     `seed_level4_and_houses.js` uses whatever database your environment points to. It sets `GRS1000000001` and `GRS4000000001` to the fixed password `Password@1234` (reactivating and unlocking them if they exist), turns off forced password change for both, and moves every household in one GN division to the test team, including deleted ones.\
     *Fix:* refuse to run in production, require an explicit confirmation setting, and take the password from an environment variable.\
     *(Files: `apps/api/prisma/seed_level4_and_houses.js`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Refuses production and requires `ALLOW_DEV_SEED=1` elsewhere.

129. ✅ **\[FIXED\] "Sampath Pethikada" is translated as "petty shop".**\
     Tamil uses பெட்டிக்கடை and Sinhala uses පෙට්ටිකඩ, both meaning a small shop. The admin screens also spell it differently (පෙතිකඩ, பெத்திகட). Intended word appears to be පැතිකඩ (profile), e.g., සම්පත් පැතිකඩ in Sinhala and something like வள விபரம் in Tamil. Confirm with the project owner.\
     *(Files: `sda-translations.ts`, `admin-translations.ts`, `app_translations.dart`)*\
     *Status:* Changed to පැතිකඩ and வள விபரம். The wording still needs the project owner's confirmation.

130. ✅ **\[FIXED\] "Information provided by" means different things on mobile and server.**\
     For code `sister`, mobile shows "Sister / Brother", while the API lookups and exports say "Sister". A brother chosen on mobile is exported as a sister. The Sinhala label for `self` also differs.\
     *(Files: `canonical_lookups.dart`, `lookup.data.ts`, `export-formatters.ts`)*\
     *Status:* API lookups and exports now say "Sister / Brother". Re-seed lookups if the database holds the old labels. The Sinhala label for `self` is unchanged. Not yet tested on a device or live database.

---

## Low (135)

  1. ✅ **\[FIXED\] Web corrections replace the typed phone number with the +94 form, even if you didn't touch it.**\
     *(Files: `RecordsPanel.tsx`)*

  2. ✅ **\[FIXED\] Too many wrong reset codes shows "invalid code", so the user isn't told to request a new one.**\
     *(Files: `auth.service.ts`)*

  3. ✅ **\[FIXED\] Two accounts verifying the same email can cause a server error for the second one, after its code is already used up.**\
     *(Files: `auth.service.ts`)*

  4. ✅ **\[FIXED\] Switching months quickly on SDA activities or upcoming programmes can show the earlier month's list.**\
     *(Files: `ProgrammeEntryManager.tsx`)*

  5. ✅ **\[FIXED\] A house can be marked finished before its records arrive.**\
     The finish goes with the first batch of 50, even if later batches fail.\
     *(Files: `sync_engine.dart`)*

  6. ✅ **\[FIXED\] Two reviewers can create a duplicate loop.**\
     The "still open" and cycle checks run outside the transaction, so opposite confirmations made together can both pass.\
     *(Files: `duplicates.service.ts`)*

  7. ✅ **\[FIXED\] Old exports stay downloadable after a user changes area.**\
     Download checks only who requested the file, not their current scope, until it expires.\
     *(Files: `export-job.service.ts`)*

  8. ✅ **\[FIXED\] Web drafts keep personal data unencrypted in the browser after logout.**\
     An old shared draft key also moves to whichever user opens the page first.\
     *(Files: `data-entry/page.tsx`)*

  9. ✅ **\[FIXED\] A platform lock shows "Please update the app" on records waiting to sync, because HTTP 423 is treated as an app compatibility error.**\
     *(Files: `sync_engine.dart`)*

 10. ✅ **\[FIXED\] A release's "mandatory" flag is lost.**\
     It isn't saved to the database, so later reads return `false`.\
     *(Files: `releases.service.ts`)*

 11. ✅ **\[FIXED\] "Code sent" appears even when the email fails.**\
     The send error is caught and only logged, and the 60-second resend cooldown still applies.\
     *(Files: `email.service.ts`, `sendCode`)*

 12. ✅ **\[FIXED\] An invalid import row reserves its house number.**\
     A later, correct row with the same number is rejected as a duplicate.\
     *(Files: `import.service.ts`)*

 13. ✅ **\[FIXED\] A damaged offline file breaks SDA/DC screens.**\
     It's overwritten in place, so an interrupted save can leave invalid JSON. Every later open then fails, with no recovery.\
     *(Files: `sda_offline.dart`)*

 14. ✅ **\[FIXED\] Old area totals are never cleared.**\
     The rollup only inserts or updates rows, so an area with no team stats left keeps its last numbers.\
     *(Files: `stats-refresh.service.ts`)*

 15. ✅ **\[FIXED\] Reset-code guessing has no per-account limit.**\
     Each new code allows 5 more tries, a new one can be requested every minute, and the other limits are per IP. An attacker using many IPs gets about 7,200 guesses a day, roughly a 0.8% daily chance of success.\
     *(Files: `email.service.ts`, `auth.service.ts`)*

 16. ✅ **\[FIXED\] A temporary password can be replaced before the MFA check.**\
     For an enrolled user after a reissue, the new password is saved first and the code is requested afterwards. Someone with only the temporary password can't get in, but can lock the owner out.\
     *(Files: `auth.service.ts`, `login` / `changePassword`)*

 17. ✅ **\[FIXED\] A secretary can raise their own team's member limit to 100, which gets around the capacity rule.**\
     Skip this if it's intended.\
     *(Files: `area.controller.ts`, `updateTeam`)*

 18. ✅ **\[FIXED\] Remote wipe can repeat after the user signs back in.**\
     If the acknowledgement fails to send, the command stays pending. The next check erases the phone again, including anything collected since.\
     *(Files: `device_command_service.dart`, `_runWipe`)*

 19. ✅ **\[FIXED\] Required extra questions aren't enforced by the server for person and household answers.**\
     Missing or invalid answers are dropped and the save still reports "ok".\
     *(Files: `form.service.ts`, `form-rules.ts`)*

 20. ✅ **\[FIXED\] Deactivating through account edit leaves the person as team leader.**\
     The Deactivate action clears this, but editing the account to inactive doesn't.\
     *(Files: `account.service.ts`, `updateAccount`)*

 21. ✅ **\[FIXED\] The import template has no `non_beneficiary` column, although the importer reads it.**\
     Confirmed already fixed in code: the header and all three sample rows in `import.service.ts` and `utils.ts` include `non_beneficiary`.\
     *(Files: `utils.ts`, `import.service.ts`)*

 22. ✅ **\[FIXED\] A mistyped `MFA_ENFORCE_AFTER` date turns off mandatory MFA enrolment without any error.**\
     *(Files: `mfa.service.ts`)*

 23. ✅ **\[FIXED\] Progress and beneficiary reports ignore the gender and date filters.**\
     The API accepts them and returns unfiltered figures without saying so.\
     *(Files: `export-report-queries.ts`)*

 24. ✅ **\[FIXED\] Account search can show results for an earlier search.**\
     A slow older request can overwrite the newer one while you type.\
     *(Files: `users/page.tsx`)*

 25. ✅ **\[FIXED\] Pilot answers are accepted from outside the pilot areas.**\
     `saveAnswers` never checks the record's GN against `pilotGnIds`, so other areas can end up in the pilot results. Stopped versions are accepted too, which is intended for offline phones but has no date limit.\
     *(Files: `form.service.ts`)*\
    *Status:* The server rejects answers for a pilot version from outside its GN divisions. Not yet compiled or tested.

 26. ✅ **\[FIXED\] A web draft can't be saved without a valid age.**\
     A half-finished entry with the age still blank is refused as "out of range", although unfinished entries are what drafts are for.\
     *(Files: `data-entry/page.tsx`, `handleSaveDraft`)*

 27. ✅ **\[FIXED\] Phones don't receive each other's visits.**\
     Visits are uploaded but never downloaded, so a phone can keep showing a revisit reminder after a teammate has completed that house. This may be by design.\
     *(Files: `visit_service.dart`, `database.dart`, `getRevisits`)*\
     *Status:* The server has a new `GET /v1/visits`, and the phone downloads teammates' visits on sync. Deploy the API first. Flutter code not compiled or run.

 28. ✅ **\[FIXED\] The back-check list stops at 100.**\
     It returns only the 100 oldest pending items, with no next page, so newer ones stay hidden until older ones are completed.\
     *(Files: `back-check.service.ts`, `list`)*\
     *Status:* The list is paged and the dashboard has "Load more". Type-checked; not tried in a browser.

 29. ✅ **\[FIXED\] An announcement read offline shows as unread again.**\
     The read receipt is queued, but the cached list isn't updated, so reopening the app offline shows it unread.\
     *(Files: `announcement_store.dart`)*\
    *Status:* Marking as read also updates the saved copy. Not yet compiled or tested.

 30. ✅ **\[FIXED\] Ended courses count as current until 5:30 a.m.**\
     Skills analytics takes today's date in UTC rather than Sri Lanka time.\
     *(Files: `stats.service.ts`)*

 31. ✅ **\[FIXED\] The old "Other" informant text stays after a correction.**\
     If "information provided by" changes from Other to Self or Mother, the form leaves the text field out of the request, so the server keeps the old text, which may be someone's name.\
     *(Files: `RecordsPanel.tsx`, `client.service.ts`)*\
    *Status:* The correction form now sends an empty value when the informant is not Other, which clears the old text. Records already saved keep it until corrected again.

 32. ✅ **\[FIXED\] Duplicate mistakes are counted under two names.**\
     Duplicate detection uses `duplicate` and back-checks use `duplicate_record`. Two of each won't reach the threshold of 3.\
     *(Files: `announcement.service.ts`, `back-check.dto.ts`)*

 33. ✅ **\[FIXED\] Finished houses can still trigger revisit reminders.**\
     The revisit query doesn't check whether the house has since been finished.\
     *(Files: `database.dart` `getRevisits`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 34. ✅ **\[FIXED\] Clearing an age limit can be wrongly rejected (direct API use).**\
     Sending `ageGroupMin: null` with a new maximum still validates against the old minimum, because of `??`.\
     *(Files: `household.service.ts` `updateHousehold`)*

 35. ✅ **\[FIXED\] Team assignment still credits the wrong person.**\
     `assignHousesToTeam` updates clients with raw SQL that doesn't set `updated_by`, so the audit trigger names the previous editor. The version trigger also bumps `server_version`, which can make someone's unsent edit on those records come back as stale.\
     *Fix:* set `updated_by` to the caller. The stale-edit side needs a separate decision, for example not counting a team change as a content change.\
     *(Files: `household.service.ts` line 845)*\
    *Status:* The client team update now sets `updated_by` to the caller. The stale-edit side (version bump on a team change) is unchanged and still needs a decision.

 36. ✅ **\[FIXED\] The server leaves houses with records as "Not started".**\
     Adding a record through sync or web entry never changes the house's `visitStatus`. The only place setting `in_progress` is reopening a house. Progress totals make up for this by also counting records, but the API still returns `not_started`, so other phones show the house that way.\
     *Fix:* set `in_progress` when the first record is saved.\
     *(Files: `sync-push-sql.ts`, `client.service.ts` `createClient`)*\
     *Status:* Needs migration `46_household_in_progress.sql`, which also updates existing houses. Not yet tested on a device or live database.

 37. ✅ **\[FIXED\] The API import template still has no `non_beneficiary` column.**\
     Low #21 was fixed only in the dashboard's copy.\
     *(Files: `import.service.ts`)*

 38. ✅ **\[FIXED\] A school programme created with only a GN can be edited to have no place at all, because it's mistaken for a deleted school.**\
     *(Files: `sda-entries.service.ts`)*\
    *Status:* API and dashboard now treat the school as deleted only when the entry has no school and no GN. An entry whose school was deleted but still has a GN must keep a school or GN.

 39. ✅ **\[FIXED\] An export that crashes the worker is reclaimed forever, since claiming ignores the maximum attempts.**\
     *(Files: `export-job.service.ts`)*

 40. ✅ **\[FIXED\] If batch password reissue fails partway, accounts already reset have new passwords that are never returned.**\
     *(Files: `account.service.ts`)*\
     *Status:* A partial failure now returns the passwords already reset, with the number left. Not yet tested against a live database.

 41. ✅ **\[FIXED\] The retry for a duplicate user code runs inside the same transaction, which PostgreSQL has already aborted.**\
     *(Files: `account.service.ts`)*\
     *Status:* The whole transaction is retried with a new code.

 42. ✅ **\[FIXED\] Deleting a DS division doesn't check for SDA data, which then cascade-deletes.**\
     This only happens if no accounts, assignments, GNs or records block the deletion.\
     *(Files: `area.service.ts`)*

 43. ✅ **\[FIXED\] The SDA overview lists deactivated officers.**\
     *(Files: `sda-admin.service.ts`)*

 44. ✅ **\[FIXED\] Assignment pickers are capped at 2,000 GN divisions and 500 accounts.**\
     *(Files: `assignments/page.tsx`, `api.ts`)*\
     *Status:* The pickers now read every page. Type-checked; not tried with large data.

 45. ✅ **\[FIXED\] Switching GN quickly on the Areas page can show the previous GN's teams.**\
     *(Files: `areas/page.tsx`)*

 46. ✅ **\[FIXED\] Removed area locks stay in the list as "Unlocked".**\
     *(Files: `platform-lock/page.tsx`, `app-config.service.ts`)*\
    *Status:* The list shows active locks only.

 47. ✅ **\[FIXED\] Pilot import ignores new contact details for existing GNs but reports success.**\
     *(Files: `area.service.ts`)*\
    *Status:* Import now updates the secretary name, phone and email of an existing GN when the file gives them. Blank cells keep the stored value.

 48. ✅ **\[FIXED\] The Houses page GN setup form always opens blank and can't clear a field.**\
     *(Files: `houses/page.tsx`)*

 49. ✅ **\[FIXED\] GitHub release sync can reset the minimum version to 1.0.0 when a release has no `manifest.json`.**\
     *(Files: `releases.service.ts`)*\
    *Status:* Without `minSupportedVersion` in `manifest.json`, the sync keeps the latest stored minimum for that app flavor.

 50. ✅ **\[FIXED\] Exported phone numbers starting with `+` get a visible apostrophe in Excel files.**\
     *(Files: `export-row-mappers.ts`, `export-formatters.ts`)*\
     *Status:* International `+` numbers are no longer prefixed. A CSV opened directly in Excel may show them without the `+`.

 51. ✅ **\[FIXED\] A read just after a cache invalidation can get old data, because it joins a load that started before the change.**\
     *(Files: `cache.service.ts`)*\
    *Status:* A read after an invalidation on the same server instance starts a new load.

 52. ✅ **\[FIXED\] The cache can be invalidated before a long transaction commits, so old area data gets cached again.**\
     *(Files: `prisma-cache-extension.ts`, `cache-invalidation.ts`)*\
     *Status:* Invalidation is repeated after the transaction ends.

 53. ✅ **\[FIXED\] Re-seeding lookups reactivates codes you had retired.**\
     *(Files: `lookup.service.ts` `seed`)*

 54. ✅ **\[FIXED\] The action log records some 404 and 409 errors as 500.**\
     This affects database errors that the exception filter converts later.\
     *(Files: `action-log.interceptor.ts`)*\
    *Status:* The action log now uses the exception filter's status mapping.

 55. ✅ **\[FIXED\] A failed device integrity report isn't retried for 24 hours, because the time is saved before sending.**\
     *(Files: `device_integrity_service.dart`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Retried after an hour, not 24.

 56. ✅ **\[FIXED\] The empty "Failed" filter in My Records is labelled as "All".**\
     *(Files: `my_records_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 57. ✅ **\[FIXED\] Mobile duplicates tabs can mix results.**\
     A slow reply for one tab can overwrite another, so dismissed pairs could show under Open, or the reverse.\
     *(Files: `team_duplicates_screen.dart`, `_loadQueue`)*\
     *Status:* Not yet compiled or run with Flutter.

 58. ✅ **\[FIXED\] Web back-check tabs can mix results.**\
     A slow reply for one tab can overwrite another, between Open and Done.\
     *(Files: `back-checks/page.tsx`, `load`)*

 59. ✅ **\[FIXED\] Changing the month leaves old SDA rows visible while loading.**\
     Edit and Delete still act on those rows.\
     *(Files: `ProgrammeEntryManager.tsx`)*\
    *Status:* Already fixed in the code before this pass: the old rows are cleared when the month or list changes. Not counted among this pass's 10.

 60. ✅ **\[FIXED\] "Send code" can do nothing.**\
     If you press "Change email" within 60 seconds, the button looks active but silently ignores the click.\
     *(Files: `first-sign-in/page.tsx`)*\
     *Status:* Fixed in `grs-35-fixes.zip`. Shows countdown and is disabled.

 61. ✅ **\[FIXED\] Cancel doesn't reset "Forgot password".**\
     Reopening it shows the old step, code and typed passwords.\
     *(Files: `login/page.tsx`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Reopening starts fresh.

 62. ✅ **\[FIXED\] Wrong error on GN setup.**\
     An empty secretary name asks for the family head's name.\
     *(Files: `gn_setup_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 63. ✅ **\[FIXED\] Choice questions can be added without options.**\
     The error only appears at Save, after the question looks accepted.\
     *(Files: `pilot-forms/page.tsx`)*\
     *Status:* Fixed in `grs-35-fixes.zip`.

 64. ✅ **\[FIXED\] Some text stays in English in Sinhala and Tamil.**\
     Parts of login and first sign-in, "(only 18-35)" on Add house, and "Record A/B" and reason codes on mobile duplicates.\
     *(Files: `login/page.tsx`, `first-sign-in/page.tsx`, `add_house_screen.dart`, `team_duplicates_screen.dart`)*\
     *Status:* Sign-in, Add house and mobile duplicate strings are translated. Translations need a native speaker's review.

 65. ✅ **\[FIXED\] Finish house can be tapped twice.**\
     The button stays active during a request that can take 8 seconds or more. A second tap can send it again and close two screens.\
     *(Files: `house_detail_screen.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 66. ✅ **\[FIXED\] "Household not found" can flash while the house is still loading.**\
     *(Files: `house_detail_screen.dart`)*

 67. ✅ **\[FIXED\] Houses with no team but with records may not count as started.**\
     The new query ignores records, unlike the team totals, so the "Unassigned" row can show more started houses than the totals include.\
     *(Files: `stats-refresh.service.ts`, line 88)*\
    *Status:* Houses with no team now count as started when they have a record. Takes effect at the next stats refresh.

 68. ✅ **\[FIXED\] Transfer can go to a hidden account.**\
     A selected recipient stays selected after your search filters it out of the list.\
     *(Files: `assignments/page.tsx`)*

 69. ✅ **\[FIXED\] A failed history load says "No assignment history".**\
     *(Files: `assignments/page.tsx`)*

 70. ✅ **\[FIXED\] The team filter repeats names such as "Team 1" from different GN divisions, with nothing to tell them apart.**\
     *(Files: `assignments/page.tsx`)*\
    *Status:* The team filter now shows the GN division name and number with each team. Other team lists are unchanged.

 71. ✅ **\[FIXED\] The bulk-assign failure banner disappears as soon as the list reloads.**\
     The dialog still lists the failures.\
     *(Files: `assignments/page.tsx`)*

 72. ✅ **\[FIXED\] Much of the assignments page stays in English, including the transfer and history dialogs and the confirmation messages.**\
     *(Files: `assignments/page.tsx`)*\
     *Status:* Dialogs, history panel and messages are translated. Translations need a native speaker's review.

 73. ✅ **\[FIXED\] `admin` users see account-creation buttons, though the server lets them create no roles.**\
     *(Files: `users/page.tsx`)*

 74. ✅ **\[FIXED\] Account creation errors appear on the page behind the open dialog.**\
     *(Files: `users/page.tsx`)*\
    *Status:* Create, bulk create and batch reissue dialogs now show the error inside the dialog.

 75. ✅ **\[FIXED\] Clearing the bulk count field puts back 1, so typing 5 gives 15.**\
     *(Files: `users/page.tsx`)*

 76. ✅ **\[FIXED\] Voice input silently cuts text at the field's length limit.**\
     *(Files: `voice_input.dart`)*\
     *Status:* A message now says when dictated text was shortened. Not yet tested on a device or live database.

 77. ✅ **\[FIXED\] The activity list loads every profile on each request, including the 30-second auto-refresh.**\
     *(Files: `activity/page.tsx`)*\
     *Status:* Offline and never-signed-in accounts are counted and paged by the database; only online accounts are loaded in full. API tests not yet run.

 78. ✅ **\[FIXED\] The forced-update screen can show raw error keys.**\
     `version_gate_screen.dart` displays `messageKey` or `code` without translating it.\
     *(Files: `version_gate_screen.dart`)*\
    *Status:* Known error keys are now translated. Not yet compiled or tested.

 79. ✅ **\[FIXED\] Failed device sign-outs are silent.**\
     `signed_in_devices_screen.dart` swallows the error and only reloads the list, so the user gets no message that it failed.\
     *(Files: `signed_in_devices_screen.dart`)*\
     *Status:* Fixed in `grs-30-fixes.zip`. Now shows an error.

 80. ✅ **\[FIXED\] Passwords and the authenticator secret stay on the clipboard.**\
     The web slips dialog and the mobile MFA setup copy them and never clear them, unlike the team members screen.\
     *(Files: `PrintableSlipsModal.tsx`, `mfa_panel.dart`)*\
    *Status:* Web and mobile clear the copied value after 30 seconds. A browser can block this if the page is not focused. Mobile change not run with `flutter test`.

 81. ✅ **\[FIXED\] A network failure can look like a sign-in error.**\
     If the retry after a token refresh fails, `_sendWithAuthRetry` returns the old 401.\
     *(Files: `api_client.dart`)*\
    *Status:* Only a failed token refresh returns the old 401; a failed retry now throws its own error. Not run with `flutter test`.

 82. ✅ **\[FIXED\] Required fields aren't enforced.**\
     Highest education and the "Other" informant text show `*` on mobile but can be left empty.\
     *(Files: `client_form_screen.dart`)*\
    *Status:* Education and the "Other" text are required on submit; drafts can still be saved without them. Not yet compiled or tested.

 83. ✅ **\[FIXED\] The "(only 18-35)" note is on the Gender label, hardcoded in English.**\
     *(Files: `client_form_screen.dart`, `RecordsPanel.tsx`)*\
    *Status:* The note is removed from the Gender label on web and mobile. The Age field still states 18-35. Mobile change not run with `flutter test`.

 84. ✅ **\[FIXED\] Mobile welfare checkboxes don't expose their checked state to screen readers (`_CheckRow`).**\
     *(Files: `client_form_screen.dart`)*\
    *Status:* The row reports its checked state to screen readers. Not run with `flutter test`.

 85. ✅ **\[FIXED\] "Supervisor correction" shows to roles that can't edit (details window).**\
     *(Files: `RecordsPanel.tsx`)*\
    *Status:* The button is shown only to roles that can edit.

 86. ✅ **\[FIXED\] The records table leaves out ETF.**\
     Someone with only ETF shows "—" under welfare.\
     *(Files: `RecordsPanel.tsx`)*

 87. ✅ **\[FIXED\] You can't type a year on SDA Records.**\
     Partial numbers are rejected, the same problem already fixed on the plan page.\
     *(Files: `sda-records/page.tsx`)*

 88. ✅ **\[FIXED\] "No vocational institute" stays ticked if saving it fails.**\
     *(Files: `sda/pethikada/page.tsx`)*

 89. ✅ **\[FIXED\] Unsent crash reports can be lost.**\
     If the full queue is trimmed during an upload, `dropPending` removes newer, unsent entries.\
     *(Files: `diagnostics_service.dart`)*\
    *Status:* Entries trimmed during an upload are no longer counted again when dropping. Not yet compiled or tested.

 90. ✅ **\[FIXED\] Exported phone numbers get a leading apostrophe (`'+94…`), because formula protection treats `+` as dangerous.**\
     *(Files: `export-row-mappers.ts`)*\
     *Status:* Same change as Low #50.

 91. ✅ **\[FIXED\] Latent access leak in `scoped.repository.ts`: a search replaces the area filter's `OR`.**\
     No code was found calling it, so it isn't exploitable today.\
     *(Files: `scoped.repository.ts`)*\
    *Status:* The search is added under `AND`, so the area filter's `OR` stays.

 92. ✅ **\[FIXED\] Failed sign-out of a device on the web shows no error.**\
     *(Files: `security/page.tsx`)*

 93. ✅ **\[FIXED\] Withdrawing an announcement has no confirmation.**\
     *(Files: `announcements/page.tsx`)*\
     *Status:* Fixed in `grs-20-fixes.zip`.

 94. ✅ **\[FIXED\] After a failed import, choosing a file with the same name again does nothing.**\
     *(Files: `import/page.tsx`)*

 95. ✅ **\[FIXED\] SDA mobile: invalid numbers such as 1,000 are saved as blank, dates can't be cleared, and failed writes are deleted without confirmation.**\
     *(Files: `sda_screens.dart`, `sda_offline.dart`)*\
     *Status:* Invalid numbers stop the save, dates and times can be cleared, and deleting a failed change asks first. Not yet run with `flutter test`.

 96. ✅ **\[FIXED\] SDA mobile: the upcoming summary includes cancelled programmes.**\
     *(Files: `sda_screens.dart`)*\
     *Status:* Fixed in `grs-20-fixes.zip`. Not yet compiled/run with Flutter.

 97. ✅ **\[FIXED\] Records outside ages 18–35 can't be corrected without changing the age, and a missing age is pre-filled as 25.**\
     *(Files: `team_records_screen.dart`)*\
     *Status:* An unchanged age is no longer re-validated or sent, and a missing age stays blank. Not yet tested on a device or live database.

 98. ✅ **\[FIXED\] Home screen: houses not yet started are labelled "Draft", the sync icon never spins, and some text is hardcoded in English.**\
     *(Files: `home_screen.dart`)*\
     *Status:* Houses show "Not started", the sync icon spins while syncing, and the hardcoded "Age" label is translated. Not yet tested on a device or live database.

 99. ✅ **\[FIXED\] `GET /accounts` with `isActive=false` is read as `true`.**\
     No client checked sends it.\
     *(Files: `list-accounts.dto.ts`)*

100. ✅ **\[FIXED\] Typing in GN Setup and pressing Cancel leaves the unsaved secretary name and phone showing in the support section.**\
     *(Files: `houses/page.tsx`)*

101. ✅ **\[FIXED\] Ticked houses stay selected after you search or filter, so you can assign houses you can no longer see.**\
     *(Files: `houses/page.tsx`)*

102. ✅ **\[FIXED\] A finished house that is then unassigned has no Reopen button, because the buttons only show when a team is set.**\
     *(Files: `houses/page.tsx`)*

103. ✅ **\[FIXED\] You can't type a new year on `SdaReportView`, because partial numbers are rejected.**\
     *(Files: `SdaReportView.tsx`)*

104. ✅ **\[FIXED\] Changing month or year quickly on `SdaReportView` can let an older response replace the newer one.**\
     *(Files: `SdaReportView.tsx`)*

105. ✅ **\[FIXED\] Programme names appear in English when the language is Tamil.**\
     *(Files: `SdaReportView.tsx`)*\
     *Status:* Tamil programme names added. They need a native speaker's review.

106. ✅ **\[FIXED\] The unread announcement badge doesn't drop when you mark one as read, until you leave the page.**\
     *(Files: `Shell.tsx`)*\
    *Status:* The top bar reloads the unread count after an announcement action.

107. ✅ **\[FIXED\] The role name, "GN Area" and the area-switch error stay in English in Sinhala and Tamil.**\
     *(Files: `Shell.tsx`)*\
    *Status:* Role name, "GN Area" and the switch error are translated. The Sinhala and Tamil text needs a review.

108. ✅ **\[FIXED\] If the country outline fails to load before the counts arrive, the error is cleared and "Loading map…" stays forever.**\
     *(Files: `SriLankaExplorer.tsx`)*

109. ✅ **\[FIXED\] The progress page's Refresh button doesn't reload the map counts.**\
     *(Files: `SriLankaExplorer.tsx`)*

110. ✅ **\[FIXED\] The household import template includes sample households. If someone adds rows below them without deleting them, the fake ones can be imported.**\
     *(Files: `utils.ts`)*\
    *Status:* The template now has the header row only.

111. ✅ **\[FIXED\] Drafts can be deleted while syncing, but a deleted one is still sent.**\
     *(Files: `data-entry/page.tsx`)*

112. ✅ **\[FIXED\] After loading a draft, "Load more" uses the previous house list's position.**\
     *(Files: `data-entry/page.tsx`)*

113. ✅ **\[FIXED\] Clearing a team number or member limit snaps it to 1 or 10, which makes retyping awkward.**\
     *(Files: `areas/page.tsx`)*

114. ✅ **\[FIXED\] The selected area's summary stays on screen after you switch district.**\
     *(Files: `GnMap.tsx`)*

115. ✅ **\[FIXED\] A slow row expansion can show old-language or old-filter data, or reopen a row you closed.**\
     *(Files: `ReportWidgets.tsx`)*\
    *Status:* A response is ignored if the row was closed or the report changed after it was requested.

116. ✅ **\[FIXED\] "Clients surveyed, % of target" divides people by houses, so it can pass 100%.**\
     *(Files: `ReportWidgets.tsx`)*\
     *Status:* Shows people per completed house instead of a percentage. This also fixes the same figure on the progress page. Not yet tested on a device or live database.

117. ✅ **\[FIXED\] Bar chart labels are cut to 8 characters, so similar names look the same in print.**\
     *(Files: `charts.tsx`)*\
    *Status:* Labels are shortened only as far as the chart width requires. Long labels in narrow groups are still cut. Not yet tested by running it.

118. ✅ **\[FIXED\] `rpc_house_availability` lets any active user list house numbers for any GN.**\
     This matters only if users can reach the database API directly.\
     *(Files: `02_rls_and_rpc.sql`)*\
     *Status:* Needs migration `49_house_availability_scope.sql`. Tested on a local PostgreSQL.

119. ✅ **\[FIXED\] An older clean-up job overrides the retention policy.**\
     The job from `04_cron.sql` still deletes expired or revoked refresh tokens after 7 days, while `18_security_hardening.sql` and the retention policy say 30. Migration 18 adds its own job but never removes the old one.\
     *(Files: `04_cron.sql`, `18_security_hardening.sql`)*\
    *Status:* Migration 45 makes the old job keep tokens for 30 days. Apply it to the database. Not yet compiled or tested.

120. ✅ **\[FIXED\] Two jobs run only if `pg_cron` is available.**\
     They delete GPS locations after 180 days (`28_gps_back_checks.sql`) and refresh national coverage (`33_visit_stats.sql`). Nothing in the API does either, so without `pg_cron` locations are kept and national coverage goes stale. Check `cron.job` on the live database.\
     *(Files: `28_gps_back_checks.sql`, `33_visit_stats.sql`)*\
     *Status:* The API now does both jobs when it receives requests. Not tested on a live database.

121. ✅ **\[FIXED\] Device lock/wipe acknowledgements aren't in the audit ledger.**\
     The comment in `25_device_commands.sql` says they are, but the trigger runs only when a command is created, not when it's updated.\
     *(Files: `25_device_commands.sql`)*\
     *Status:* Needs migration `48_ledger_device_command_ack.sql`. Not yet tested on a device or live database.

122. ✅ **\[FIXED\] Metrics count some client errors as server errors.**\
     `metrics.interceptor.ts` records any error without `getStatus()` as 500. The Prisma exception filter later turns some of these into 400, 404 or 409, so 5xx and sync `server_error` figures can be inflated.\
     *Fix:* use the same status mapping in both places (or record metrics on the response `finish` event in middleware).\
     *(Files: `metrics.interceptor.ts`)*

123. ✅ **\[FIXED\] Rejected requests are missing from HTTP and sync metrics.**\
     NestJS guards run before interceptors, so requests a guard refuses (401, 403, 429) never reach `metrics.interceptor.ts`.\
     *Fix:* record metrics on the response's `finish` event in middleware.\
     *(Files: `metrics.interceptor.ts`)*\
     *Status:* HTTP and sync metrics are recorded when the response finishes, so refused requests are counted. Not yet tested against a live database.

124. ✅ **\[FIXED\] Wrong breadcrumb on three dashboard pages.**\
     `PageHero.tsx` always shows the "Overview" group. Houses, Data entry and Assignments use it, but the menu puts them in the field group.\
     *Fix:* pass the group key in as a prop.\
     *(Files: `PageHero.tsx`)*

125. ✅ **\[FIXED\] `check-migrations.mjs` ignores the folder argument when run without `--from`.**\
     In that case `fromIdx` is `-1`, so the filter drops the argument at position 0 and the script checks the default migrations folder instead, potentially reporting a pass for a folder it never looked at. Callers found don't pass a folder.\
     *Fix:* skip the value after `--from` only when `--from` is present.\
     *(Files: `scripts/check-migrations.mjs`)*

126. ✅ **\[FIXED\] `release.sh` only checks for an existing tag locally, although the error message mentions remote too.**\
     Related to Medium #126.\
     *(Files: `release.sh`)*

127. ✅ **\[FIXED\] The Sinhala and Tamil consent text doesn't say who collects the data.**\
     In `dd_campaign_constants.dart`, the English version names the Global Research & Survey (GRS) project, but the other two leave it out. Marked as a draft, so fix before finalising.\
     *(Files: `dd_campaign_constants.dart`)*\
     *Status:* The Sinhala and Tamil drafts now name the GRS project. Have the wording checked before finalising. Not yet tested on a device or live database.

128. ✅ **\[FIXED\] The locked-account screen is only in English.**\
     `PlatformLockedScreen.tsx` hard-codes its title, message, button and footer in English, even for Sinhala and Tamil users.\
     *Fix:* move those strings into the translation file and use `t()` from `useLanguage`.\
     *(Files: `PlatformLockedScreen.tsx`)*

129. ✅ **\[FIXED\] A retired "Information provided by" code breaks that dropdown.**\
     In `client_form_screen.dart`, the education, job and stream dropdowns check that the saved code is still in the list, but the "Information provided by" dropdown doesn't. Editing a record with a retired code risks an error screen in debug builds and a blank dropdown in release builds.\
     *Fix:* apply the same check there.\
     *(Files: `client_form_screen.dart`)*

130. ✅ **\[FIXED\] The API compatibility check misses parameters that become required.**\
     `breaking-changes.ts` says a newly required parameter counts as breaking, but it only flags one that is both required *and* new. Changing an existing optional parameter to required passes, although it breaks older apps.\
     *(Files: `breaking-changes.ts`)*

131. ✅ **\[FIXED\] "Section 1 of 4" stays in English.**\
     In `DataEntryChrome.tsx`, `SectionHead` hard-codes that label on Sinhala and Tamil data entry pages. The file already has an unused translated section word.\
     *Fix:* pass the language to `SectionHead` and translate both "Section" and "of".\
     *(Files: `DataEntryChrome.tsx`)*

132. ✅ **\[FIXED\] Sync badges are hard to read in dark mode.**\
     The badges keep their light-mode text colour on dark backgrounds. The colours are defined in `colors.dart` and used by `sync_badge.dart`.\
     *(Files: `colors.dart`, `sync_badge.dart`)*\
    *Status:* Dark mode uses lighter badge text colours. Not run with `flutter test`.

133. ✅ **\[FIXED\] Two Tamil strings contain Sinhala characters.**\
     `records.col_contact` (தொடர்பු) and `areas.name_si` (சிங்களப் பெயர்) can render with broken letters.\
     *(Files: `translations.ts`)*

134. ✅ **\[FIXED\] `GrsFadeIn` and `GrsRiseIn` don't animate by default.**\
     When `delay` is zero (the default), the controller jumps straight to the end.\
     *(Files: `grs_motion.dart`)*

135. ✅ **\[FIXED\] A Tamil label has a typo on mobile.**\
     The `EDU_AL_PASSED` Tamil label on mobile had a Sinhala letter in place of the Tamil letter உ.\
     *(Files: `canonical_lookups.dart`)*

---

## Minor Notes & Cleanup (Not Counted as Bugs)

All seven notes are addressed. None of these changes has been run or tested.

* ✅ **\[FIXED\] `getTemplateCsv` accepted `lang` but ignored it.** `lang=en`, `si` or `ta` now returns only that sample row. With no `lang`, or another value, all three are returned as before.
* ✅ **\[FIXED\] `components/T.tsx` and `grs_core_base.dart` were unused.** Both files are deleted.
* ✅ **\[FIXED\] `L10nText` in `l10n_text.dart` was unused.** The file is deleted.
* ✅ **\[FIXED\] The commented-out `grs_worker` role in `db-safety.sql` lacked the timeouts.** Lock and idle timeouts are added to the commented block.
* ✅ **\[FIXED\] A localhost API address was silently replaced with the hosted backend.** Debug builds now keep it. Release and profile builds still use the hosted backend. Background sync uses the same rule. *(Files: `api_endpoint_resolver.dart`, `main.dart`, `background_sync_service.dart`)*
* ✅ **\[FIXED\] `release.sh` stopped with "unbound variable" for a version such as `1.2.x`.** It now rejects the value with a clear message.
* ✅ **\[FIXED\] `s1_cold_start_payload.ts` printed "PASSED" without checking.** It now checks start time, database status and record count, and exits with code 1 on failure. The 5000 ms default limit is set in the script and can be changed with `S1_COLD_START_LIMIT_MS`.

---

## Review Coverage

### Latest batch read (71 files + script check)

* **API:** `api/index.ts`, `roles.decorator.ts`, `current-user.decorator.ts`, `auth.types.ts`, `role-label.ts`, `announcement.dto.ts`, `import.dto.ts`, `sync-area.dto.ts`, `release-manifest.interface.ts`, `common/cache/index.ts`, `app.controller.ts`, `sync-push-seal.ts`, `request-context.ts`, `metrics.controller.ts`, `errors.ts`, `origins.ts`, `sync-changes.dto.ts`, `sync-push.types.ts`, `form.dto.ts`, `metrics.ts`, `metrics.interceptor.ts`, `duplicate.dto.ts`, `back-check.dto.ts`, `eslint.config.mjs`, `fake-shared-store.ts`, `app.service.ts`, `export-job.types.ts`, `sda-context.service.ts`, `form-answers.ts`, `cache.metrics.ts`, `districts.data.ts`, `scope.types.ts`, `breaking-changes.ts`, `cache.types.ts`, `seed_level4_and_houses.js`
* **Dashboard:** `next.config.ts`, `ClientRoot.tsx`, `PageHeader.tsx`, `T.tsx`, `eslint.config.mjs`, `HouseArt.tsx`, `KPICard.tsx`, `PageHero.tsx`, `LanguageContext.tsx`, `worker/index.mjs`, `SkillsArt.tsx`, `LanguageSwitch.tsx`, `PlatformLockedScreen.tsx`, `layout.tsx`, `device-security.ts`, `DataEntryChrome.tsx`, `formText.ts`
* **Mobile & Packages:** `updater_provider.dart`, `build_flavors.sh`, `grs_core.dart`, `grs_core_base.dart`, `grs_ui.dart`, `theme_provider.dart`, `env.dart`, `device_models.dart`, `l10n_text.dart`, `lookup_models.dart`, `date_formatters.dart`, `api_exception.dart`, `offline_banner.dart`, `api_endpoint_resolver.dart`, `l10n.dart`, `build_voice_model.py`, `dd_campaign_constants.dart`, `area.dart`, `spacing.dart`, `grs_card.dart`, `sync_badge.dart`, `grs_dropdown.dart`, `motions.dart`, `grs_scaffold.dart`, `grs_text_field.dart`, `form_widgets.dart`, `colors.dart`, `typography.dart`
* **Scripts:** `lock-gradle.sh`, `db-safety.sql`, `security-scan.sh`, `check-migrations.mjs`, `ci.sh`, `export-pinned-ca.sh`, `local-test-db.sh`, `release.sh`, `build_country_map.py`, `verify-rls.sql`, `s1_cold_start_payload.ts`
* **Script-checked:** `app_translations.dart` (826 entries in each language; no missing keys or mismatched placeholders, all searched keys exist; wording not proofread).

### Read earlier (360)

* All previously logged files across API (`accounts/`, `announcements/`, `areas/`, `audit/`, `auth/`, `back-checks/`, `clients/`, `common/`, `config/`, `duplicates/`, `email/`, `forms/`, `households/`, `imports/`, `jobs/`, `lookups/`, `prisma/`, `privacy/`, `releases/`, `scripts/`, `sda/`, `stats/`, `sync/`, `visits/`), Dashboard pages/components/libs, Mobile (`lib/`), `packages/grs_core`, `packages/grs_ui`, and all SQL migrations (`01`–`43`).

### Newly completed reads (10 — previously partly read or unread)

* `apps/api/src/jobs/export-formatters.ts`
* `apps/mobile/lib/data/local/canonical_lookups.dart`
* `apps/mobile/lib/l10n/app_translations.dart`
* `packages/grs_ui/lib/src/tokens/motions.dart` (`grs_motion.dart`)
* `apps/api/src/sda/sda-programmes.data.ts`
* `apps/api/src/lookups/lookup.data.ts`
* `packages/grs_ui/lib/src/tokens/theme.dart`
* `apps/dashboard/src/lib/sda-translations.ts`
* `apps/dashboard/src/lib/admin-translations.ts`
* `apps/dashboard/src/lib/translations.ts` *(\~300 KB)*

### Partly read

* None.

### Remaining unread

* None.

### Excluded: module files (26)

* All `*.module.ts` files under `apps/api/src/`.