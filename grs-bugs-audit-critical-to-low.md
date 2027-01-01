# GRS Bugs Audit (Sorted: Critical to Low)

This report consolidates all identified bugs from the GRS audit, ordered strictly from **Critical** to **Low** severity.

---

## Summary

| Severity | Total | Fixed | Open |
| :--- | :---: | :---: | :---: |
| **Critical** | 1 | 1 | 0 |
| **High** | 49 | 31 | 18 |
| **Medium** | 125 | 43 | 82 |
| **Low** | 121 | 24 | 97 |
| **Total** | **296** | **99** | **197** |

---

**Fix status:** 99 fixed (✅), 0 partly fixed, 197 open (⬜).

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

32. ⬜ **\[OPEN\] A super admin often can't send announcements.**\
    The area dropdown is required for them, but the API lists only areas that have repeated mistakes. With no repeated mistakes, the dropdown is empty and nothing can be sent.\
    *(Files: `announcement.service.ts` `suggestions`, `announcements/page.tsx`)*

33. ⬜ **\[OPEN\] Finished houses can still count as unfinished.**\
    "Finish house" doesn't create a visit record, but coverage and forecasting look only at visits. A house finished without a recorded visit stays `no_visit`, which can cause false "at risk" warnings and wrong redeployment suggestions.\
    *(Files: `household.service.ts` `finishHousehold`, `33_visit_stats.sql`, `visit.service.ts`)*

34. ⬜ **\[OPEN\] An SDA or DC can strip the area from accounts outside their own.**\
    If the source account has no open assignment row, transfer clears its area and signs it out without checking where it is. It checks only rank. Older non-secretary accounts may have no row, because migration 07 backfilled only from the legacy secretary assignments.\
    *(Files: `assignment.service.ts` `transfer`)*

35. ⬜ **\[OPEN\] Downloaded duplicate reports aren't masked for CDC secretaries.**\
    The preview passes `callerRole`, but `processExport` rebuilds the filters without it. The CSV/XLSX file can therefore show names and phone numbers from other GN divisions. This gets around the fix for Medium #32.\
    *(Files: `export-job.service.ts` `processExport`, `fetchDuplicateBatch`)*

36. ⬜ **\[OPEN\] Editing a GN division on the Areas page erases the secretary's name, phone and email.**\
    The GN list leaves these out, so the edit form opens blank, and saving sends empty strings that the API stores as `null`.\
    *(Files: `dashboard/.../areas/page.tsx`, `area.service.ts`)*

37. ⬜ **\[OPEN\] Raising the minimum app version can lock everyone out of the dashboard.**\
    The web app sends `X-App-Version` (default `1.0.0`), so the version gate blocks login and refresh with a 426. Fixing it then needs a still-valid session calling the API, a database edit or a dashboard redeploy.\
    *(Files: `version-gate.guard.ts`, `api.ts`)*

38. ⬜ **\[OPEN\] The dashboard's system configuration dialog can't save.**\
    It sends `minimum_app_version` and `sync_jitter_seconds`, but the API expects `min_supported_version` and `sync_jitter_max_s` and rejects unknown fields. It also reads the wrong names, so it shows defaults.\
    *(Files: `areas/page.tsx`)*

39. ⬜ **\[OPEN\] New people can be saved as consented without seeing the consent screen.**\
    "Save and next" opens the next blank form with `consent=true`. "Add beneficiary" skips the screen too if the house already has anyone in it. The consent text is personal ("my skills… data"), so the next person never agreed.\
    *(Files: `client_form_screen.dart`, `house_detail_screen.dart`)*

40. ⬜ **\[OPEN\] One typed value can break record lists.**\
    The API tries to decrypt any returned string starting with `enc:v1:`, including free text such as an address. A value like `enc:v1:x` throws an error on every query that returns that record.\
    *(Files: `pii-codec.ts` `decryptDeep`, `pii-extension.ts`, `field-encryption.service.ts`)*

41. ⬜ **\[OPEN\] The mobile SDA plan can overwrite other people's changes.**\
    It sends all 12 months without `previousCount` or `previousBeneficiaries`, so the server skips its conflict check. The earlier fix covered the dashboard only.\
    *(Files: `sda_screens.dart`, `sda-plan.service.ts`)*

42. ⬜ **\[OPEN\] Mobile SDA screens can show one period's data under another.**\
    Loads have no request check, so a slow older response can replace a newer one after you switch month or year. On the plan screen, saving then can write one year's figures into another.\
    *(Files: `sda_screens.dart` `_ModuleState.load`)*

43. ⬜ **\[OPEN\] Member contributions never appear on Team Progress.**\
    `team_progress_screen.dart` reads `accounts` or `data`, but the server returns `items`.\
    *(Files: `team_progress_screen.dart`)*

44. ⬜ **\[OPEN\] The duplicates page always shows "—" for house number, WhatsApp, GN and team.**\
    `duplicates/page.tsx` expects flat fields, but the API returns `household.houseNo` and `whatsappE164`, with no GN name or team number.\
    *(Files: `duplicates/page.tsx`)*

45. ⬜ **\[OPEN\] A new member's password can be lost.**\
    In `team_members_screen.dart`, both add dialogs can be dismissed by tapping outside while creation is running. The account is still created, but its password is never shown.\
    *(Files: `team_members_screen.dart`)*

46. ⬜ **\[OPEN\] Server crashes are logged as `{}`.**\
    `PiiScrubber.scrub` copies an `Error` with `Object.entries`, which drops its message and stack. Passing a `TypeError` through NestJS's default filter with the logger yields `"message":"{}"`.\
    *(Files: `pii-scrubber.ts`, `structured-logger.service.ts`)*

47. ⬜ **\[OPEN\] Editing an institute on mobile erases every course's vocational stream.**\
    `courseFields` has no `vocationalStream`, and the server replaces the whole course list.\
    *(Files: `sda_screens.dart`, `sda-pethikada.service.ts`)*

48. ⬜ **\[OPEN\] Loading a web draft can put the person in the wrong house.**\
    If the area lists fail to load (for example offline), the form keeps the current GN and selected house but fills in the draft's details. Submitting saves the person there.\
    *(Files: `data-entry/page.tsx`, `handleLoadDraft`)*

49. ⬜ **\[OPEN\] Changing district can keep the old GN.**\
    If the new district's first DS has no GN divisions, `selectedGn` isn't cleared, so records go to the previous GN.\
    *(Files: `data-entry/page.tsx`, `handleDistrictChange`)*

---

## Medium (125)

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

 44. ⬜ **\[OPEN\] A wrong phone clock can freeze a house's visit status.**\
     The server accepts any `visitedAt`, including future dates, and takes the latest date as the current outcome. One "nobody home" dated next year overrides every later real visit, which skews coverage and forecasts.\
     *(Files: `visit.dto.ts`, `33_visit_stats.sql`, `visit_section.dart`)*

 45. ⬜ **\[OPEN\] "Sync All" on web drafts can create duplicate records.**\
     The draft list is saved only after the whole loop finishes. If the tab closes or reloads midway, drafts already sent are still there and can be sent again.\
     *(Files: `data-entry/page.tsx`, `handleSyncAllDrafts`)*

 46. ⬜ **\[OPEN\] A reopened web draft loses its consent version.**\
     Loading a draft restores the consent tick but not the version. Saving or submitting it then records the current version, even if the person agreed to an older one.\
     *(Files: `data-entry/page.tsx`, `handleLoadDraft`)*

 47. ⬜ **\[OPEN\] An SDA's or DC's edit can vanish without any error (mobile).**\
     If a record created offline is uploaded while the screen still shows its temporary `local-` ID, a later edit or delete of it finds nothing in the queue. Nothing is sent, and no error appears.\
     *(Files: `sda_offline.dart`, `call`)*

 48. ⬜ **\[OPEN\] Web data entry can save the same person twice.**\
     `createClient` sends no `Idempotency-Key`. If the server saves the record but the reply is lost, pressing Submit again creates a second one.\
     *(Files: `dashboard lib/api.ts`)*

 49. ⬜ **\[OPEN\] Late-synced records can escape the risk checks.**\
     Back-check rounds count records by when the server received them, but pick risky ones by when they were collected. A record collected weeks ago and synced today can be drawn at random, but usually won't be picked for its risk flags.\
     *(Files: `back-check.service.ts`, `startRound`)*

 50. ⬜ **\[OPEN\] One web correction can silently undo another.**\
     `PATCH /v1/clients/:id` has no version check, and the edit form resends name, age, address, phones and benefit ticks as they were when the list loaded. If two supervisors correct the same record, or a phone sync lands in between, the later save overwrites the earlier change without warning.\
     *(Files: `client.service.ts` `updateClient`, `RecordsPanel.tsx`)*

 51. ⬜ **\[OPEN\] An SDA or DC edit made during an upload is lost (mobile).**\
     If you edit a queued item while it's being sent, the old version goes to the server and the whole queue entry is then removed, including your edit. Deleting it during the upload doesn't stop it being created either.\
     *(Files: `sda_offline.dart`, `_flush` and `call`)*

 52. ⬜ **\[OPEN\] Two open tabs can erase each other's web drafts.**\
     Each tab reads the draft list once, when the page opens. Saving, syncing or deleting a draft then overwrites the whole stored list with that tab's own copy. If you save a draft in tab A and then another in tab B, A's draft is gone with no warning. It can also work the other way, where a stale tab brings back a draft you already sent, so it gets submitted twice.\
     *(Files: `data-entry/page.tsx`, `saveDraftsToStorage`)*

 53. ⬜ **\[OPEN\] Background sync ignores unsent visits, corrections and extra answers.**\
     It counts only records, finishes and reopens as outstanding, and cancels the retry task when those reach zero. The other items wait for a later sync.\
     *(Files: `sync_provider.dart`, `sync_engine.dart`, `background_sync_service.dart`)*

 54. ⬜ **\[OPEN\] Household extra answers can be silently overwritten.**\
     The conflict check using base runs only for person answers. If two supervisors edit the same house, the later save wins, with no audit entry for the change.\
     *(Files: `form.service.ts` `saveAnswers`)*

 55. ⬜ **\[OPEN\] SDA edits can half-save.**\
     Creating uses a transaction, but updating a programme entry, school, institute or DS profile writes the extra answers separately. If that second write fails, you get an error although the main record has already changed.\
     *(Files: `sda-entries.service.ts`, `sda-pethikada.service.ts`)*

 56. ⬜ **\[OPEN\] Team member limits can be bypassed.**\
     Account creation checks `maxMembers`, but account assignment and transfer never do, so a team can be overfilled.\
     *(Files: `assignment.service.ts`)*

 57. ⬜ **\[OPEN\] Retention anonymisation misses houses with no person records.**\
     It finds houses only through client records. Refused or empty houses keep the head's name and address indefinitely.\
     *(Files: `privacy.service.ts` `anonymiseCreatedBefore`)*

 58. ⬜ **\[OPEN\] Transfer can mix two areas (direct API use).**\
     New territory fields are merged with the old ones. A new `gnId` keeps the old `teamId`, and a new `teamId` is ignored in favour of the old GN.\
     *(Files: `assignment.service.ts`)*

 59. ⬜ **\[OPEN\] An SDA can assign staff at district level (direct API use).**\
     A request with only their own `districtId` passes the check, although an SDA should be limited to one DS division. Nothing checks that the level suits the role.\
     *(Files: `assignment.service.ts` `assertCanAssign`)*

 60. ⬜ **\[OPEN\] Records at houses with no team are missing from dashboard totals.**\
     The rollup adds those houses but puts zero for their people and benefit counts.\
     *(Files: `stats-refresh.service.ts`)*

 61. ⬜ **\[OPEN\] Erasure doesn't refresh statistics.**\
     Erasing or anonymising records never marks the team as changed, so old counts remain until something else updates that team.\
     *(Files: `privacy.service.ts`)*

 62. ⬜ **\[OPEN\] Report date filters use the upload date.**\
     They filter on `createdAt` rather than `collectedAt`, so records collected offline can land in the wrong period.\
     *(Files: `export-report-queries.ts` `buildClientWhere`)*

 63. ⬜ **\[OPEN\] Export files can outlive their 24-hour expiry.**\
     A file is deleted only when someone lists or opens that job. There is no scheduled cleanup, although the retention policy mentions an expiry job.\
     *(Files: `export-job.service.ts` `expireIfStale`)*

 64. ⬜ **\[OPEN\] Dismiss can overwrite a confirmed duplicate.**\
     `dismiss` takes no lock and doesn't recheck the status when writing. If it races with confirm, the pair shows dismissed while the record stays marked as a duplicate.\
     *(Files: `duplicates.service.ts`)*

 65. ⬜ **\[OPEN\] The assignments list stops at 200.**\
     It has no next page, and `total` reports only the number returned, so older assignments are silently hidden.\
     *(Files: `assignment.service.ts` `listActive`)*

 66. ⬜ **\[OPEN\] A mistyped area lock reports success but locks nothing.**\
     The lock form takes the area ID as free text, and the API saves it without checking that the area exists. If a super admin types a GN number such as 123A instead of the internal ID, or pastes a wrong ID, the dashboard says the lock was set while people in that area carry on working.\
     *(Files: `app-config.controller.ts` `updateAreaLock`, `platform-lock/page.tsx`)*

 67. ⬜ **\[OPEN\] Erasure deletes all extra answers.**\
     The privacy service removes only typed text answers, and its comment says fixed-choice answers are kept for statistics. But it also sets the name to `[erased]`, which fires the `clients_purge_form_answers` trigger and deletes every answer for that person. This affects single erasure and bulk anonymisation.\
     *Fix:* remove the `[erased]` condition from the trigger, if keeping those answers is what you intend.\
     *(Files: `privacy.service.ts` `linkedDataWrites` / `eraseSubject`, `36_pilot_forms.sql` line 44)*

 68. ⬜ **\[OPEN\] An edit made during upload gets rejected (mobile).**\
     If a record is edited while it's uploading, the revision check skips the whole `ok` update, so the phone never saves the new `serverVersion`. For an already-synced record, the next push is then rejected as `STALE_VERSION`, although nobody else changed it. For a new record edited during its first upload, an agent gets `RECORD_LOCKED` if agent editing is off.\
     *Fix:* always save `base_version` on `ok`, and apply only the status change under the revision check.\
     *(Files: `sync_engine.dart` line 296, `database.dart` `updateClientSyncStatus`)*

 69. ⬜ **\[OPEN\] A house can still be finished with records missing (mobile).**\
     The query that holds back a finish checks `base_version IS NULL` for rejected records. The column is `NOT NULL DEFAULT 0`, so this never matches. A house with a rejected, never-uploaded record can be marked completed. This looks like a gap in the fix for Low #5.\
     *Fix:* use `base_version = 0`.\
     *(Files: `database.dart` line 1519)*

 70. ⬜ **\[OPEN\] A server record can be turned into a draft and deleted locally (mobile).**\
     "Save draft" is hidden only when the status is exactly `synced`. An uploaded record with a pending, failed or rejected edit still shows it. Saving as draft stops the edit uploading, and "Delete draft" then removes the phone's copy while the server keeps the old one.\
     *Fix:* also hide both buttons when `base_version > 0`.\
     *(Files: `client_form_screen.dart` lines 238 and 1058)*

 71. ⬜ **\[OPEN\] Editing a record on a new phone can wipe its extra answers.**\
     Sync downloads records but not their extra-question answers. On a new or reinstalled phone, the edit form therefore opens those questions blank and saves the blank set. If the same secretary originally answered them, the server accepts it and overwrites the old answers. Required questions have to be filled in again, and optional ones are simply lost.\
     *Fix:* fetch the saved answers before allowing an edit, or don't upload answers that were never loaded or changed.\
     *(Files: `client_form_screen.dart` lines 260 and 382, `form.service.ts` `saveAnswers`)*

 72. ⬜ **\[OPEN\] SDAs and DCs can read staff assignment history from any area.**\
     `getForProfile` checks only the account's rank, not its area. With an account ID, an SDA or DC can see the full posting history of lower-ranked staff anywhere. The fix for Medium #18 covered assigning, but not this read.\
     *Fix:* call `assertTargetInScope` here too.\
     *(Files: `assignment.service.ts` line 396)*

 73. ⬜ **\[OPEN\] A DC can read GN secretary contacts in any district.**\
     `getGnDivisionById` restricts secretaries, team members and SDAs, but not DCs.\
     *(Files: `area.service.ts`)*

 74. ⬜ **\[OPEN\] Removing an account from its team leaves its GN access (direct API use).**\
     `teamId: null` keeps the profile's `gnId`, which sync and scope filters still trust.\
     *(Files: `account-update-policy.ts`, `account.service.ts` `updateAccount`)*

 75. ⬜ **\[OPEN\] A secretary can edit or deactivate accounts outside their team.**\
     `PATCH /accounts/:id` also allows accounts matched by GN or by creator, which the deactivate endpoint refuses.\
     *(Files: `account.service.ts`)*

 76. ⬜ **\[OPEN\] Moving a team member through account edit leaves the old assignment open.**\
     Only secretaries get `accountAssignment` updated, so history goes stale and a later transfer may move the old territory.\
     *(Files: `account.service.ts`)*

 77. ⬜ **\[OPEN\] A cold start doesn't save the refreshed profile (mobile).**\
     Tokens are saved, but role, area and "must change password" aren't. The next offline start uses the old values.\
     *(Files: `auth_provider.dart` `checkColdStart`)*

 78. ⬜ **\[OPEN\] The team leader counts against capacity on the dashboard.**\
     The API's `activeMembers` includes the secretary, but the member limit counts only agents. A limit of 10 can show as full with 9 agents.\
     *(Files: `area.service.ts` `getTeams`, `users/page.tsx`)*

 79. ⬜ **\[OPEN\] "Download area" can leave another area's houses missing (mobile).**\
     Downloading area B removes most of area A's local houses. Switching back to A only pulls recent changes, until the user downloads again.\
     *(Files: `area_download_service.dart`, `sync_provider.dart`)*

 80. ⬜ **\[OPEN\] An interrupted download resumes with the old area's cursor (likely).**\
     The cursor isn't tied to an area, so houses in the new one could be skipped.\
     *(Files: `area_download_service.dart`)*

 81. ⬜ **\[OPEN\] Phones in a locked area can't receive a remote lock or wipe.**\
     `/v1/device` isn't exempt from the platform lock.\
     *(Files: `jwt-auth.guard.ts`)*

 82. ⬜ **\[OPEN\] Wrong passwords on "add email" don't count toward lockout.**\
     A signed-in session can guess at the general rate limit.\
     *(Files: `auth.service.ts`, `addPendingEmail`)*

 83. ⬜ **\[OPEN\] Wrong MFA codes never lock the account.**\
     At 5 tries a minute, someone with the password has roughly a 2% chance per day of guessing a code.\
     *(Files: `mfa.service.ts`)*

 84. ⬜ **\[OPEN\] Token theft detection leaves rotated mobile tokens usable.**\
     It doesn't clear `replacedBy`, so a recently rotated token can still be replayed within 24 hours.\
     *(Files: `auth.service.ts`, `refreshTokens`)*

 85. ⬜ **\[OPEN\] Areas with no visits yet are forecast "at risk", even with a distant deadline.**\
     Their daily rate is zero, so the forecast can also suggest moving agents to them.\
     *(Files: `forecast.ts`)*

 86. ⬜ **\[OPEN\] Refused requests are missing from the action log.**\
     Role guards reject with 403 before the logging interceptor runs.\
     *(Files: `action-log.interceptor.ts`, `roles.guard.ts`)*

 87. ⬜ **\[OPEN\] "Add another" house keeps the old pilot answers on screen.**\
     The answers are cleared, but the text and number fields in `VoiceField` keep their old controller text. A required question then blocks saving although it looks filled, and an optional one is silently not saved.\
     *(Files: `add_house_screen.dart`, `_resetForm`)*

 88. ⬜ **\[OPEN\] Copying a pilot form keeps the wrong kind of area.**\
     Copy changes the form type but doesn't clear the picked areas. After picking GN divisions, copying an SDA form and saving it lets you start the pilot with GN IDs instead of DS IDs. The API accepts them, so the pilot reaches nobody.\
     *(Files: `pilot-forms/page.tsx`, line 72)*

 89. ⬜ **\[OPEN\] Device security can show the previous account's phones.**\
     The old device list isn't cleared, and a late reply isn't ignored. A lock or wipe can carry the other account's device ID, or go to all devices if the list changes after you pick one.\
     *(Files: `device-security/page.tsx`, `choose` and `loadAccount`)*

 90. ⬜ **\[OPEN\] The web Transfer dialog offers every role.**\
     A secretary's GN division can be transferred to a DC or SDA account, and the server doesn't check the role either. Audit Medium 59 mentions the missing role check, but not that the normal screen allows this.\
     *(Files: `assignments/page.tsx`, `TransferDialog`)*

 91. ⬜ **\[OPEN\] Roles show as the literal text `role.roleKey`, `role.item.role` and `role.selectedUser.role`.**\
     See lines 344, 477 and 777. The fix is `${...}` interpolation.\
     *(Files: `activity/page.tsx`)*

 92. ⬜ **\[OPEN\] Mobile team capacity counts the secretary.**\
     A team with 9 agents can show as full. It also counts only the first page of accounts. This is the mobile version of Medium #78.\
     *(Files: `team_members_screen.dart`)*

 93. ⬜ **\[OPEN\] Team Progress undercounts large teams.**\
     Lists capped at 500 overwrite the server's full totals.\
     *(Files: `team_progress_screen.dart`)*

 94. ⬜ **\[OPEN\] Copied passwords can stay on the clipboard.**\
     Leaving the members screen cancels the 30-second auto-clear.\
     *(Files: `team_members_screen.dart`)*

 95. ⬜ **\[OPEN\] Android Back can close the one-time credentials dialog, losing the passwords.**\
     *(Files: `team_members_screen.dart`)*

 96. ⬜ **\[OPEN\] `25A` and `25 A` are saved as different house numbers (`25A` and `25/A`), so one house can be duplicated.**\
     *(Files: `grs-validators.ts`)*

 97. ⬜ **\[OPEN\] The activity page can show stale results.**\
     A slow earlier search or history request can overwrite a newer one.\
     *(Files: `activity/page.tsx`)*

 98. ⬜ **\[OPEN\] Extra questions vanish silently if they fail to load, so required ones can be skipped.**\
     *(Files: `ExtraQuestions.tsx`)*

 99. ⬜ **\[OPEN\] Account names go into the printed credential slips as raw HTML.**\
     `fullName` is written with `doc.write` without escaping, and the server only checks that it's non-empty and within 255 characters. Someone who can set a name could alter or hide content on the printout, which contains passwords. The content security policy in the code should block scripts, but not injected markup or styles. Escape the name before writing it.\
     *(Files: `PrintableSlipsModal.tsx`)*

100. ⬜ **\[OPEN\] Double-tapping Save can create duplicate people.**\
     `_saveRecord` has no "saving" guard and can wait up to 3 seconds for GPS. Each tap on a new record generates a new ID.\
     *(Files: `client_form_screen.dart`)*

101. ⬜ **\[OPEN\] Mobile logout can leave the server session active.**\
     `logout()` doesn't refresh an expired access token. The server's 401 is ignored and only the phone's tokens are cleared.\
     *(Files: `api_client.dart`)*

102. ⬜ **\[OPEN\] Most mobile API calls have no timeout.**\
     A stalled connection can leave the app waiting, and a stuck token refresh blocks the requests behind it.\
     *(Files: `api_client.dart`)*

103. ⬜ **\[OPEN\] Phone and WhatsApp numbers aren't validated on the phone.**\
     The record saves, then the server rejects it at sync, possibly after the collector has left the house.\
     *(Files: `client_form_screen.dart`)*

104. ⬜ **\[OPEN\] Drafts accept people outside ages 18–35.**\
     Their details are stored, although the code comment says such data must not be recorded.\
     *(Files: `client_form_screen.dart`)*

105. ⬜ **\[OPEN\] Unsaved Pethikada profile edits get wiped.**\
     Saving or deleting a school or institute reloads the whole profile form from the server.\
     *(Files: `sda/pethikada/page.tsx`)*

106. ⬜ **\[OPEN\] Mobile SDA plan shows a beneficiaries field for programme 6, which has no target.**\
     Entering a value makes the server reject the whole save.\
     *(Files: `sda_screens.dart`)*

107. ⬜ **\[OPEN\] SDA changes rejected during a later sync still appear in lists as if saved.**\
     *(Files: `sda_offline.dart`, `_overlay`)*

108. ⬜ **\[OPEN\] Leave and holiday entries (codes 11–14) are counted as programmes in the mobile summary and the report's activity total.**\
     *(Files: `sda_screens.dart`, `sda-report.aggregate.ts`)*

109. ⬜ **\[OPEN\] With "All areas" selected, one click clears or overwrites every area's deadline without confirmation.**\
     Over 1,000 areas, the request is rejected.\
     *(Files: `ForecastSection.tsx`)*

110. ⬜ **\[OPEN\] A DS or GN division named like a district (such as Matara) is shown as its province in the performance panel.**\
     *(Files: `progress/page.tsx`)*

111. ⬜ **\[OPEN\] The "EPF / ETF" figure counts people with both twice.**\
     "People surveyed, % of target" divides people by houses.\
     *(Files: `progress/page.tsx`)*

112. ⬜ **\[OPEN\] Changing district or DS quickly can leave the previous area's GN list loaded, risking an import into the wrong GN.**\
     A second file can also be dropped mid-upload.\
     *(Files: `import/page.tsx`; `houses/page.tsx` has the same loading race)*

113. ⬜ **\[OPEN\] Team Records lists a record with unsent edits twice, as the local copy and the server copy.**\
     *(Files: `team_records_screen.dart`)*

114. ⬜ **\[OPEN\] If loading teams fails after switching GN, the error only goes to the console.**\
     The previous GN's houses stay listed under the new GN, and Add House would save into the new one.\
     *(Files: `houses/page.tsx`, `loadGnData`)*

115. ⬜ **\[OPEN\] Errors from Add House and GN Setup show in the page banner behind the open popup.**\
     This includes "please answer these questions", so the button seems to do nothing.\
     *(Files: `houses/page.tsx`)*

116. ⬜ **\[OPEN\] If a DS name doesn't match the boundary file, or the GN boundary file fails to load, the map goes blank with no message.**\
     The "unmatched areas" note is hidden too.\
     *(Files: `SriLankaExplorer.tsx`)*

117. ⬜ **\[OPEN\] Saving after syncing the open draft saves nothing.**\
     `editingDraftId` stays set, so "Save Draft" reports success but writes nothing. Pressing Submit would also create the person twice.\
     *(Files: `data-entry/page.tsx`, `handleSyncSingle`, `handleSyncAllDrafts`)*

118. ⬜ **\[OPEN\] A draft set to "existing house" with no house chosen creates a new one on sync.**\
     It can carry the previous GN's house details, because changing GN doesn't clear them.\
     *(Files: `data-entry/page.tsx`, `syncSingleDraft`, `handleGnChange`)*

119. ⬜ **\[OPEN\] The next family member can't be added in a GN with over 30 houses.**\
     After you register a house, the reloaded first page doesn't include it, so the house dropdown goes blank.\
     *(Files: `data-entry/page.tsx`)*

120. ⬜ **\[OPEN\] Deleting a draft takes one click, with no confirmation.**\
     *(Files: `data-entry/page.tsx`)*

121. ⬜ **\[OPEN\] The consent statement is English only, even in Sinhala and Tamil.**\
     This matters for PDPA work.\
     *(Files: `data-entry/page.tsx`)*

122. ⬜ **\[OPEN\] The System Configuration dialog crashes while loading.**\
     `const [setAppConfig] = useState(null)` makes `setAppConfig` null, so calling it throws and the fields stay empty. This is separate from the wrong field names already in the audit; fix both.\
     *(Files: `areas/page.tsx`, line 192)*

123. ⬜ **\[OPEN\] Cleared or broken CSV text can still import the old rows.**\
     The grid keeps them, including the sample rows.\
     *(Files: `areas/page.tsx`)*

124. ⬜ **\[OPEN\] The import grid starts with four sample areas and made-up secretaries.**\
     One click on Import creates them as real data.\
     *(Files: `areas/page.tsx`)*

125. ⬜ **\[OPEN\] Old action logs are never deleted.**\
     `23_user_action_log.sql` creates `grs_run_action_log_retention()` for the 400-day limit, but no migration schedules it and the API never calls it. Unless scheduled by hand, the rows stay forever.\
     *(Files: `23_user_action_log.sql`)*

---

## Low (121)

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
     People using the template can't set it.\
     *(Files: `utils.ts`, `import.service.ts`)*

 22. ✅ **\[FIXED\] A mistyped `MFA_ENFORCE_AFTER` date turns off mandatory MFA enrolment without any error.**\
     *(Files: `mfa.service.ts`)*

 23. ✅ **\[FIXED\] Progress and beneficiary reports ignore the gender and date filters.**\
     The API accepts them and returns unfiltered figures without saying so.\
     *(Files: `export-report-queries.ts`)*

 24. ✅ **\[FIXED\] Account search can show results for an earlier search.**\
     A slow older request can overwrite the newer one while you type.\
     *(Files: `users/page.tsx`)*

 25. ⬜ **\[OPEN\] Pilot answers are accepted from outside the pilot areas.**\
     `saveAnswers` never checks the record's GN against `pilotGnIds`, so other areas can end up in the pilot results. Stopped versions are accepted too, which is intended for offline phones but has no date limit.\
     *(Files: `form.service.ts`)*

 26. ⬜ **\[OPEN\] A web draft can't be saved without a valid age.**\
     A half-finished entry with the age still blank is refused as "out of range", although unfinished entries are what drafts are for.\
     *(Files: `data-entry/page.tsx`, `handleSaveDraft`)*

 27. ⬜ **\[OPEN\] Phones don't receive each other's visits.**\
     Visits are uploaded but never downloaded, so a phone can keep showing a revisit reminder after a teammate has completed that house. This may be by design.\
     *(Files: `visit_service.dart`, `database.dart`, `getRevisits`)*

 28. ⬜ **\[OPEN\] The back-check list stops at 100.**\
     It returns only the 100 oldest pending items, with no next page, so newer ones stay hidden until older ones are completed.\
     *(Files: `back-check.service.ts`, `list`)*

 29. ⬜ **\[OPEN\] An announcement read offline shows as unread again.**\
     The read receipt is queued, but the cached list isn't updated, so reopening the app offline shows it unread.\
     *(Files: `announcement_store.dart`)*

 30. ⬜ **\[OPEN\] Ended courses count as current until 5:30 a.m.**\
     Skills analytics takes today's date in UTC rather than Sri Lanka time.\
     *(Files: `stats.service.ts`)*

 31. ⬜ **\[OPEN\] The old "Other" informant text stays after a correction.**\
     If "information provided by" changes from Other to Self or Mother, the form leaves the text field out of the request, so the server keeps the old text, which may be someone's name.\
     *(Files: `RecordsPanel.tsx`, `client.service.ts`)*

 32. ⬜ **\[OPEN\] Duplicate mistakes are counted under two names.**\
     Duplicate detection uses `duplicate` and back-checks use `duplicate_record`. Two of each won't reach the threshold of 3.\
     *(Files: `announcement.service.ts`, `back-check.dto.ts`)*

 33. ⬜ **\[OPEN\] Finished houses can still trigger revisit reminders.**\
     The revisit query doesn't check whether the house has since been finished.\
     *(Files: `database.dart` `getRevisits`)*

 34. ⬜ **\[OPEN\] Clearing an age limit can be wrongly rejected (direct API use).**\
     Sending `ageGroupMin: null` with a new maximum still validates against the old minimum, because of `??`.\
     *(Files: `household.service.ts` `updateHousehold`)*

 35. ⬜ **\[OPEN\] Team assignment still credits the wrong person.**\
     `assignHousesToTeam` updates clients with raw SQL that doesn't set `updated_by`, so the audit trigger names the previous editor. The version trigger also bumps `server_version`, which can make someone's unsent edit on those records come back as stale.\
     *Fix:* set `updated_by` to the caller. The stale-edit side needs a separate decision, for example not counting a team change as a content change.\
     *(Files: `household.service.ts` line 845)*

 36. ⬜ **\[OPEN\] The server leaves houses with records as "Not started".**\
     Adding a record through sync or web entry never changes the house's `visitStatus`. The only place setting `in_progress` is reopening a house. Progress totals make up for this by also counting records, but the API still returns `not_started`, so other phones show the house that way.\
     *Fix:* set `in_progress` when the first record is saved.\
     *(Files: `sync-push-sql.ts`, `client.service.ts` `createClient`)*

 37. ⬜ **\[OPEN\] The API import template still has no `non_beneficiary` column.**\
     Low #21 was fixed only in the dashboard's copy.\
     *(Files: `import.service.ts`)*

 38. ⬜ **\[OPEN\] A school programme created with only a GN can be edited to have no place at all, because it's mistaken for a deleted school.**\
     *(Files: `sda-entries.service.ts`)*

 39. ⬜ **\[OPEN\] An export that crashes the worker is reclaimed forever, since claiming ignores the maximum attempts.**\
     *(Files: `export-job.service.ts`)*

 40. ⬜ **\[OPEN\] If batch password reissue fails partway, accounts already reset have new passwords that are never returned.**\
     *(Files: `account.service.ts`)*

 41. ⬜ **\[OPEN\] The retry for a duplicate user code runs inside the same transaction, which PostgreSQL has already aborted.**\
     *(Files: `account.service.ts`)*

 42. ⬜ **\[OPEN\] Deleting a DS division doesn't check for SDA data, which then cascade-deletes.**\
     This only happens if no accounts, assignments, GNs or records block the deletion.\
     *(Files: `area.service.ts`)*

 43. ⬜ **\[OPEN\] The SDA overview lists deactivated officers.**\
     *(Files: `sda-admin.service.ts`)*

 44. ⬜ **\[OPEN\] Assignment pickers are capped at 2,000 GN divisions and 500 accounts.**\
     *(Files: `assignments/page.tsx`, `api.ts`)*

 45. ⬜ **\[OPEN\] Switching GN quickly on the Areas page can show the previous GN's teams.**\
     *(Files: `areas/page.tsx`)*

 46. ⬜ **\[OPEN\] Removed area locks stay in the list as "Unlocked".**\
     *(Files: `platform-lock/page.tsx`, `app-config.service.ts`)*

 47. ⬜ **\[OPEN\] Pilot import ignores new contact details for existing GNs but reports success.**\
     *(Files: `area.service.ts`)*

 48. ⬜ **\[OPEN\] The Houses page GN setup form always opens blank and can't clear a field.**\
     *(Files: `houses/page.tsx`)*

 49. ⬜ **\[OPEN\] GitHub release sync can reset the minimum version to 1.0.0 when a release has no `manifest.json`.**\
     *(Files: `releases.service.ts`)*

 50. ⬜ **\[OPEN\] Exported phone numbers starting with `+` get a visible apostrophe in Excel files.**\
     *(Files: `export-row-mappers.ts`, `export-formatters.ts`)*

 51. ⬜ **\[OPEN\] A read just after a cache invalidation can get old data, because it joins a load that started before the change.**\
     *(Files: `cache.service.ts`)*

 52. ⬜ **\[OPEN\] The cache can be invalidated before a long transaction commits, so old area data gets cached again.**\
     *(Files: `prisma-cache-extension.ts`, `cache-invalidation.ts`)*

 53. ⬜ **\[OPEN\] Re-seeding lookups reactivates codes you had retired.**\
     *(Files: `lookup.service.ts` `seed`)*

 54. ⬜ **\[OPEN\] The action log records some 404 and 409 errors as 500.**\
     This affects database errors that the exception filter converts later.\
     *(Files: `action-log.interceptor.ts`)*

 55. ⬜ **\[OPEN\] A failed device integrity report isn't retried for 24 hours, because the time is saved before sending.**\
     *(Files: `device_integrity_service.dart`)*

 56. ⬜ **\[OPEN\] The empty "Failed" filter in My Records is labelled as "All".**\
     *(Files: `my_records_screen.dart`)*

 57. ⬜ **\[OPEN\] Mobile duplicates tabs can mix results.**\
     A slow reply for one tab can overwrite another, so dismissed pairs could show under Open, or the reverse.\
     *(Files: `team_duplicates_screen.dart`, `_loadQueue`)*

 58. ⬜ **\[OPEN\] Web back-check tabs can mix results.**\
     A slow reply for one tab can overwrite another, between Open and Done.\
     *(Files: `back-checks/page.tsx`, `load`)*

 59. ⬜ **\[OPEN\] Changing the month leaves old SDA rows visible while loading.**\
     Edit and Delete still act on those rows.\
     *(Files: `ProgrammeEntryManager.tsx`)*

 60. ⬜ **\[OPEN\] "Send code" can do nothing.**\
     If you press "Change email" within 60 seconds, the button looks active but silently ignores the click.\
     *(Files: `first-sign-in/page.tsx`)*

 61. ⬜ **\[OPEN\] Cancel doesn't reset "Forgot password".**\
     Reopening it shows the old step, code and typed passwords.\
     *(Files: `login/page.tsx`)*

 62. ⬜ **\[OPEN\] Wrong error on GN setup.**\
     An empty secretary name asks for the family head's name.\
     *(Files: `gn_setup_screen.dart`)*

 63. ⬜ **\[OPEN\] Choice questions can be added without options.**\
     The error only appears at Save, after the question looks accepted.\
     *(Files: `pilot-forms/page.tsx`)*

 64. ⬜ **\[OPEN\] Some text stays in English in Sinhala and Tamil.**\
     Parts of login and first sign-in, "(only 18-35)" on Add house, and "Record A/B" and reason codes on mobile duplicates.\
     *(Files: `login/page.tsx`, `first-sign-in/page.tsx`, `add_house_screen.dart`, `team_duplicates_screen.dart`)*

 65. ⬜ **\[OPEN\] Finish house can be tapped twice.**\
     The button stays active during a request that can take 8 seconds or more. A second tap can send it again and close two screens.\
     *(Files: `house_detail_screen.dart`)*

 66. ⬜ **\[OPEN\] "Household not found" can flash while the house is still loading.**\
     *(Files: `house_detail_screen.dart`)*

 67. ⬜ **\[OPEN\] Houses with no team but with records may not count as started.**\
     The new query ignores records, unlike the team totals, so the "Unassigned" row can show more started houses than the totals include.\
     *(Files: `stats-refresh.service.ts`, line 88)*

 68. ⬜ **\[OPEN\] Transfer can go to a hidden account.**\
     A selected recipient stays selected after your search filters it out of the list.\
     *(Files: `assignments/page.tsx`)*

 69. ⬜ **\[OPEN\] A failed history load says "No assignment history".**\
     *(Files: `assignments/page.tsx`)*

 70. ⬜ **\[OPEN\] The team filter repeats names such as "Team 1" from different GN divisions, with nothing to tell them apart.**\
     *(Files: `assignments/page.tsx`)*

 71. ⬜ **\[OPEN\] The bulk-assign failure banner disappears as soon as the list reloads.**\
     The dialog still lists the failures.\
     *(Files: `assignments/page.tsx`)*

 72. ⬜ **\[OPEN\] Much of the assignments page stays in English, including the transfer and history dialogs and the confirmation messages.**\
     *(Files: `assignments/page.tsx`)*

 73. ⬜ **\[OPEN\] `admin` users see account-creation buttons, though the server lets them create no roles.**\
     *(Files: `users/page.tsx`)*

 74. ⬜ **\[OPEN\] Account creation errors appear on the page behind the open dialog.**\
     *(Files: `users/page.tsx`)*

 75. ⬜ **\[OPEN\] Clearing the bulk count field puts back 1, so typing 5 gives 15.**\
     *(Files: `users/page.tsx`)*

 76. ⬜ **\[OPEN\] Voice input silently cuts text at the field's length limit.**\
     *(Files: `voice_input.dart`)*

 77. ⬜ **\[OPEN\] The activity list loads every profile on each request, including the 30-second auto-refresh.**\
     *(Files: `activity/page.tsx`)*

 78. ⬜ **\[OPEN\] The forced-update screen can show raw error keys.**\
     `version_gate_screen.dart` displays `messageKey` or `code` without translating it.\
     *(Files: `version_gate_screen.dart`)*

 79. ⬜ **\[OPEN\] Failed device sign-outs are silent.**\
     `signed_in_devices_screen.dart` swallows the error and only reloads the list, so the user gets no message that it failed.\
     *(Files: `signed_in_devices_screen.dart`)*

 80. ⬜ **\[OPEN\] Passwords and the authenticator secret stay on the clipboard.**\
     The web slips dialog and the mobile MFA setup copy them and never clear them, unlike the team members screen.\
     *(Files: `PrintableSlipsModal.tsx`, `mfa_panel.dart`)*

 81. ⬜ **\[OPEN\] A network failure can look like a sign-in error.**\
     If the retry after a token refresh fails, `_sendWithAuthRetry` returns the old 401.\
     *(Files: `api_client.dart`)*

 82. ⬜ **\[OPEN\] Required fields aren't enforced.**\
     Highest education and the "Other" informant text show `*` on mobile but can be left empty.\
     *(Files: `client_form_screen.dart`)*

 83. ⬜ **\[OPEN\] The "(only 18-35)" note is on the Gender label, hardcoded in English.**\
     *(Files: `client_form_screen.dart`, `RecordsPanel.tsx`)*

 84. ⬜ **\[OPEN\] Mobile welfare checkboxes don't expose their checked state to screen readers (`_CheckRow`).**\
     *(Files: `client_form_screen.dart`)*

 85. ⬜ **\[OPEN\] "Supervisor correction" shows to roles that can't edit (details window).**\
     *(Files: `RecordsPanel.tsx`)*

 86. ⬜ **\[OPEN\] The records table leaves out ETF.**\
     Someone with only ETF shows "—" under welfare.\
     *(Files: `RecordsPanel.tsx`)*

 87. ⬜ **\[OPEN\] You can't type a year on SDA Records.**\
     Partial numbers are rejected, the same problem already fixed on the plan page.\
     *(Files: `sda-records/page.tsx`)*

 88. ⬜ **\[OPEN\] "No vocational institute" stays ticked if saving it fails.**\
     *(Files: `sda/pethikada/page.tsx`)*

 89. ⬜ **\[OPEN\] Unsent crash reports can be lost.**\
     If the full queue is trimmed during an upload, `dropPending` removes newer, unsent entries.\
     *(Files: `diagnostics_service.dart`)*

 90. ⬜ **\[OPEN\] Exported phone numbers get a leading apostrophe (`'+94…`), because formula protection treats `+` as dangerous.**\
     *(Files: `export-row-mappers.ts`)*

 91. ⬜ **\[OPEN\] Latent access leak in `scoped.repository.ts`: a search replaces the area filter's `OR`.**\
     No code was found calling it, so it isn't exploitable today.\
     *(Files: `scoped.repository.ts`)*

 92. ⬜ **\[OPEN\] Failed sign-out of a device on the web shows no error.**\
     *(Files: `security/page.tsx`)*

 93. ⬜ **\[OPEN\] Withdrawing an announcement has no confirmation.**\
     *(Files: `announcements/page.tsx`)*

 94. ⬜ **\[OPEN\] After a failed import, choosing a file with the same name again does nothing.**\
     *(Files: `import/page.tsx`)*

 95. ⬜ **\[OPEN\] SDA mobile: invalid numbers such as 1,000 are saved as blank, dates can't be cleared, and failed writes are deleted without confirmation.**\
     *(Files: `sda_screens.dart`, `sda_offline.dart`)*

 96. ⬜ **\[OPEN\] SDA mobile: the upcoming summary includes cancelled programmes.**\
     *(Files: `sda_screens.dart`)*

 97. ⬜ **\[OPEN\] Records outside ages 18–35 can't be corrected without changing the age, and a missing age is pre-filled as 25.**\
     *(Files: `team_records_screen.dart`)*

 98. ⬜ **\[OPEN\] Home screen: houses not yet started are labelled "Draft", the sync icon never spins, and some text is hardcoded in English.**\
     *(Files: `home_screen.dart`)*

 99. ⬜ **\[OPEN\] `GET /accounts` with `isActive=false` is read as `true`.**\
     No client checked sends it.\
     *(Files: `list-accounts.dto.ts`)*

100. ⬜ **\[OPEN\] Typing in GN Setup and pressing Cancel leaves the unsaved secretary name and phone showing in the support section.**\
     *(Files: `houses/page.tsx`)*

101. ⬜ **\[OPEN\] Ticked houses stay selected after you search or filter, so you can assign houses you can no longer see.**\
     *(Files: `houses/page.tsx`)*

102. ⬜ **\[OPEN\] A finished house that is then unassigned has no Reopen button, because the buttons only show when a team is set.**\
     *(Files: `houses/page.tsx`)*

103. ⬜ **\[OPEN\] You can't type a new year on `SdaReportView`, because partial numbers are rejected.**\
     *(Files: `SdaReportView.tsx`)*

104. ⬜ **\[OPEN\] Changing month or year quickly on `SdaReportView` can let an older response replace the newer one.**\
     *(Files: `SdaReportView.tsx`)*

105. ⬜ **\[OPEN\] Programme names appear in English when the language is Tamil.**\
     *(Files: `SdaReportView.tsx`)*

106. ⬜ **\[OPEN\] The unread announcement badge doesn't drop when you mark one as read, until you leave the page.**\
     *(Files: `Shell.tsx`)*

107. ⬜ **\[OPEN\] The role name, "GN Area" and the area-switch error stay in English in Sinhala and Tamil.**\
     *(Files: `Shell.tsx`)*

108. ⬜ **\[OPEN\] If the country outline fails to load before the counts arrive, the error is cleared and "Loading map…" stays forever.**\
     *(Files: `SriLankaExplorer.tsx`)*

109. ⬜ **\[OPEN\] The progress page's Refresh button doesn't reload the map counts.**\
     *(Files: `SriLankaExplorer.tsx`)*

110. ⬜ **\[OPEN\] The household import template includes sample households. If someone adds rows below them without deleting them, the fake ones can be imported.**\
     *(Files: `utils.ts`)*

111. ⬜ **\[OPEN\] Drafts can be deleted while syncing, but a deleted one is still sent.**\
     *(Files: `data-entry/page.tsx`)*

112. ⬜ **\[OPEN\] After loading a draft, "Load more" uses the previous house list's position.**\
     *(Files: `data-entry/page.tsx`)*

113. ⬜ **\[OPEN\] Clearing a team number or member limit snaps it to 1 or 10, which makes retyping awkward.**\
     *(Files: `areas/page.tsx`)*

114. ⬜ **\[OPEN\] The selected area's summary stays on screen after you switch district.**\
     *(Files: `GnMap.tsx`)*

115. ⬜ **\[OPEN\] A slow row expansion can show old-language or old-filter data, or reopen a row you closed.**\
     *(Files: `ReportWidgets.tsx`)*

116. ⬜ **\[OPEN\] "Clients surveyed, % of target" divides people by houses, so it can pass 100%.**\
     *(Files: `ReportWidgets.tsx`)*

117. ⬜ **\[OPEN\] Bar chart labels are cut to 8 characters, so similar names look the same in print.**\
     *(Files: `charts.tsx`)*

118. ⬜ **\[OPEN\] `rpc_house_availability` lets any active user list house numbers for any GN.**\
     This matters only if users can reach the database API directly.\
     *(Files: `02_rls_and_rpc.sql`)*

119. ⬜ **\[OPEN\] An older clean-up job overrides the retention policy.**\
     The job from `04_cron.sql` still deletes expired or revoked refresh tokens after 7 days, while `18_security_hardening.sql` and the retention policy say 30. Migration 18 adds its own job but never removes the old one.\
     *(Files: `04_cron.sql`, `18_security_hardening.sql`)*

120. ⬜ **\[OPEN\] Two jobs run only if `pg_cron` is available.**\
     They delete GPS locations after 180 days (`28_gps_back_checks.sql`) and refresh national coverage (`33_visit_stats.sql`). Nothing in the API does either, so without `pg_cron` locations are kept and national coverage goes stale. Check `cron.job` on the live database.\
     *(Files: `28_gps_back_checks.sql`, `33_visit_stats.sql`)*

121. ⬜ **\[OPEN\] Device lock/wipe acknowledgements aren't in the audit ledger.**\
     The comment in `25_device_commands.sql` says they are, but the trigger runs only when a command is created, not when it's updated.\
     *(Files: `25_device_commands.sql`)*

---

## Review Coverage

### Read this round (10)

* `apps/dashboard/src/app/data-entry/page.tsx`
* `apps/dashboard/src/app/areas/page.tsx`
* `apps/dashboard/src/lib/gn-map.ts`
* `apps/dashboard/src/components/GnMap.tsx`
* `apps/dashboard/src/components/MapPeople.tsx`
* `apps/dashboard/src/components/CommandPalette.tsx`
* `apps/dashboard/src/components/ReportWidgets.tsx`
* `apps/dashboard/src/components/sda/charts.tsx`
* `apps/api/src/jobs/export-columns.registry.ts`
* `apps/api/prisma/migrations/02_rls_and_rpc.sql`

### Read earlier (301)

* **Migrations:**
  * `apps/api/prisma/migrations/03_triggers.sql`
  * `apps/api/prisma/migrations/32_household_visits.sql`
  * `apps/api/prisma/migrations/33_visit_stats.sql`
  * `apps/api/prisma/migrations/43_audit_once_and_member_count.sql`
* **API:**
  * `apps/api/src/accounts/account-bulk-policy.ts`
  * `apps/api/src/accounts/account-create-policy.ts`
  * `apps/api/src/accounts/account-update-policy.ts`
  * `apps/api/src/accounts/account.controller.ts`
  * `apps/api/src/accounts/account.service.ts`
  * `apps/api/src/accounts/assignment.service.ts`
  * `apps/api/src/accounts/dto/assign-account.dto.ts`
  * `apps/api/src/accounts/dto/create-account.dto.ts`
  * `apps/api/src/accounts/dto/create-bulk-accounts.dto.ts`
  * `apps/api/src/accounts/dto/end-assignment.dto.ts`
  * `apps/api/src/accounts/dto/list-account-activity.dto.ts`
  * `apps/api/src/accounts/dto/list-accounts.dto.ts`
  * `apps/api/src/accounts/dto/list-assignments.dto.ts`
  * `apps/api/src/accounts/dto/transfer-account.dto.ts`
  * `apps/api/src/accounts/dto/update-account.dto.ts`
  * `apps/api/src/announcements/announcement.controller.ts`
  * `apps/api/src/announcements/announcement.service.ts`
  * `apps/api/src/announcements/repeated.ts`
  * `apps/api/src/areas/area.controller.ts`
  * `apps/api/src/areas/area.service.ts`
  * `apps/api/src/areas/dto/area.dto.ts`
  * `apps/api/src/audit/action-log.interceptor.ts`
  * `apps/api/src/audit/audit-feed.dto.ts`
  * `apps/api/src/audit/audit-feed.service.ts`
  * `apps/api/src/audit/audit.controller.ts`
  * `apps/api/src/auth/activity.interceptor.ts`
  * `apps/api/src/auth/auth-lockout.ts`
  * `apps/api/src/auth/auth.constants.ts`
  * `apps/api/src/auth/auth.controller.ts`
  * `apps/api/src/auth/auth.service.ts`
  * `apps/api/src/auth/client-channel.policy.ts`
  * `apps/api/src/auth/credential.service.ts`
  * `apps/api/src/auth/device-binding.ts`
  * `apps/api/src/auth/device-commands.service.ts`
  * `apps/api/src/auth/device.controller.ts`
  * `apps/api/src/auth/draft-key.controller.ts`
  * `apps/api/src/auth/dto/add-email.dto.ts`
  * `apps/api/src/auth/dto/change-password.dto.ts`
  * `apps/api/src/auth/dto/device-command.dto.ts`
  * `apps/api/src/auth/dto/forgot-password.dto.ts`
  * `apps/api/src/auth/dto/heartbeat.dto.ts`
  * `apps/api/src/auth/dto/login.dto.ts`
  * `apps/api/src/auth/dto/logout.dto.ts`
  * `apps/api/src/auth/dto/refresh-token.dto.ts`
  * `apps/api/src/auth/dto/reset-password.dto.ts`
  * `apps/api/src/auth/dto/switch-area.dto.ts`
  * `apps/api/src/auth/dto/update-profile.dto.ts`
  * `apps/api/src/auth/dto/verify-email.dto.ts`
  * `apps/api/src/auth/jwt-auth.guard.ts`
  * `apps/api/src/auth/jwt-keys.service.ts`
  * `apps/api/src/auth/jwt.strategy.ts`
  * `apps/api/src/auth/login-rate-limits.ts`
  * `apps/api/src/auth/mfa/mfa.controller.ts`
  * `apps/api/src/auth/mfa/mfa.dto.ts`
  * `apps/api/src/auth/mfa/mfa.service.ts`
  * `apps/api/src/auth/mfa/totp.ts`
  * `apps/api/src/auth/refresh-cookie.ts`
  * `apps/api/src/auth/roles.guard.ts`
  * `apps/api/src/auth/security-admin.controller.ts`
  * `apps/api/src/auth/session-activity.service.ts`
  * `apps/api/src/auth/sessions.service.ts`
  * `apps/api/src/back-checks/back-check.controller.ts`
  * `apps/api/src/back-checks/back-check.service.ts`
  * `apps/api/src/back-checks/gps-fix.ts`
  * `apps/api/src/back-checks/return-reasons.ts`
  * `apps/api/src/back-checks/risk.ts`
  * `apps/api/src/back-checks/rounds.ts`
  * `apps/api/src/back-checks/selection.ts`
  * `apps/api/src/clients/client.controller.ts`
  * `apps/api/src/clients/client.service.ts`
  * `apps/api/src/clients/dto/client.dto.ts`
  * `apps/api/src/common/audit/access-log.interceptor.ts`
  * `apps/api/src/common/cache/cache-invalidation.ts`
  * `apps/api/src/common/cache/cache.controller.ts`
  * `apps/api/src/common/cache/cache.policies.ts`
  * `apps/api/src/common/cache/cache.service.ts`
  * `apps/api/src/common/cache/circuit-breaker.ts`
  * `apps/api/src/common/cache/memory.store.ts`
  * `apps/api/src/common/cache/prisma-cache-extension.ts`
  * `apps/api/src/common/cache/upstash.store.ts`
  * `apps/api/src/common/crypto/field-encryption.service.ts`
  * `apps/api/src/common/crypto/pii-codec.ts`
  * `apps/api/src/common/crypto/pii-extension.ts`
  * `apps/api/src/common/crypto/secret-source.ts`
  * `apps/api/src/common/filters/prisma-client-exception.filter.ts`
  * `apps/api/src/common/idempotency/idempotency.interceptor.ts`
  * `apps/api/src/common/logging/pii-scrubber.ts`
  * `apps/api/src/common/logging/structured-logger.service.ts`
  * `apps/api/src/common/scope/scope.service.ts`
  * `apps/api/src/common/scope/scoped.repository.ts`
  * `apps/api/src/common/security/device-tracking.service.ts`
  * `apps/api/src/common/security/password-policy.service.ts`
  * `apps/api/src/common/security/rate-limit.guard.ts`
  * `apps/api/src/common/security/security-events.service.ts`
  * `apps/api/src/common/util/scrub-text.ts`
  * `apps/api/src/common/validators/grs-validators.ts`
  * `apps/api/src/config/app-config.controller.ts`
  * `apps/api/src/config/app-config.service.ts`
  * `apps/api/src/config/dto/update-config.dto.ts`
  * `apps/api/src/config/rate-limit.service.ts`
  * `apps/api/src/config/version-gate.guard.ts`
  * `apps/api/src/duplicates/duplicate-privacy.ts`
  * `apps/api/src/duplicates/duplicate-scoring.ts`
  * `apps/api/src/duplicates/duplicates.controller.ts`
  * `apps/api/src/duplicates/duplicates.service.ts`
  * `apps/api/src/email/email.service.ts`
  * `apps/api/src/forms/form-rules.ts`
  * `apps/api/src/forms/form.controller.ts`
  * `apps/api/src/forms/form.service.ts`
  * `apps/api/src/households/dto/household.dto.ts`
  * `apps/api/src/households/household.controller.ts`
  * `apps/api/src/households/household.service.ts`
  * `apps/api/src/households/tap-time.ts`
  * `apps/api/src/households/team-houses.controller.ts`
  * `apps/api/src/imports/import.controller.ts`
  * `apps/api/src/imports/import.service.ts`
  * `apps/api/src/jobs/dto/export.dto.ts`
  * `apps/api/src/jobs/export-job.service.ts`
  * `apps/api/src/jobs/export-job.utils.ts`
  * `apps/api/src/jobs/export-report-queries.ts`
  * `apps/api/src/jobs/export-row-mappers.ts`
  * `apps/api/src/jobs/export-storage.service.ts`
  * `apps/api/src/jobs/export-worker.ts`
  * `apps/api/src/jobs/export.controller.ts`
  * `apps/api/src/jobs/stats-refresh.service.ts`
  * `apps/api/src/lookups/lookup.controller.ts`
  * `apps/api/src/lookups/lookup.service.ts`
  * `apps/api/src/main.ts`
  * `apps/api/src/prisma/prisma.service.ts`
  * `apps/api/src/prisma/rls-context.ts`
  * `apps/api/src/privacy/privacy.controller.ts`
  * `apps/api/src/privacy/privacy.service.ts`
  * `apps/api/src/releases/release-flavor.ts`
  * `apps/api/src/releases/releases.controller.ts`
  * `apps/api/src/releases/releases.service.ts`
  * `apps/api/src/scripts/field-encryption.cli.ts`
  * `apps/api/src/scripts/field-encryption.plan.ts`
  * `apps/api/src/sda/dc-ds.guard.ts`
  * `apps/api/src/sda/dto/sda.dto.ts`
  * `apps/api/src/sda/sda-admin.controller.ts`
  * `apps/api/src/sda/sda-admin.service.ts`
  * `apps/api/src/sda/sda-entries.service.ts`
  * `apps/api/src/sda/sda-extra.service.ts`
  * `apps/api/src/sda/sda-pethikada.service.ts`
  * `apps/api/src/sda/sda-plan.service.ts`
  * `apps/api/src/sda/sda-report.aggregate.ts`
  * `apps/api/src/sda/sda-report.controller.ts`
  * `apps/api/src/sda/sda-report.service.ts`
  * `apps/api/src/sda/sda-scope.ts`
  * `apps/api/src/sda/sda.controller.ts`
  * `apps/api/src/stats/dto/get-progress.dto.ts`
  * `apps/api/src/stats/skills-demand.ts`
  * `apps/api/src/stats/stats.controller.ts`
  * `apps/api/src/stats/stats.service.ts`
  * `apps/api/src/sync/dto/sync-push.dto.ts`
  * `apps/api/src/sync/sync-changes.ts`
  * `apps/api/src/sync/sync-content-hash.ts`
  * `apps/api/src/sync/sync-push-scope.ts`
  * `apps/api/src/sync/sync-push-sql.ts`
  * `apps/api/src/sync/sync-push-validation.ts`
  * `apps/api/src/sync/sync.controller.ts`
  * `apps/api/src/sync/sync.service.ts`
  * `apps/api/src/tracing.ts`
  * `apps/api/src/visits/coverage.ts`
  * `apps/api/src/visits/forecast.ts`
  * `apps/api/src/visits/redeployment.ts`
  * `apps/api/src/visits/visit.controller.ts`
  * `apps/api/src/visits/visit.dto.ts`
  * `apps/api/src/visits/visit.service.ts`
* **Dashboard:**
  * `apps/dashboard/src/app/activity/page.tsx`
  * `apps/dashboard/src/app/announcements/page.tsx`
  * `apps/dashboard/src/app/assignments/page.tsx`
  * `apps/dashboard/src/app/audit/page.tsx`
  * `apps/dashboard/src/app/back-checks/page.tsx`
  * `apps/dashboard/src/app/coverage/page.tsx`
  * `apps/dashboard/src/app/device-security/page.tsx`
  * `apps/dashboard/src/app/duplicates/page.tsx`
  * `apps/dashboard/src/app/first-sign-in/page.tsx`
  * `apps/dashboard/src/app/houses/page.tsx`
  * `apps/dashboard/src/app/import/page.tsx`
  * `apps/dashboard/src/app/login/page.tsx`
  * `apps/dashboard/src/app/page.tsx`
  * `apps/dashboard/src/app/pilot-forms/page.tsx`
  * `apps/dashboard/src/app/platform-lock/page.tsx`
  * `apps/dashboard/src/app/progress/page.tsx`
  * `apps/dashboard/src/app/reports/page.tsx`
  * `apps/dashboard/src/app/sda-records/page.tsx`
  * `apps/dashboard/src/app/sda/activities/page.tsx`
  * `apps/dashboard/src/app/sda/pethikada/page.tsx`
  * `apps/dashboard/src/app/sda/plan/page.tsx`
  * `apps/dashboard/src/app/sda/upcoming/page.tsx`
  * `apps/dashboard/src/app/security/page.tsx`
  * `apps/dashboard/src/app/showcase/page.tsx`
  * `apps/dashboard/src/app/skills/page.tsx`
  * `apps/dashboard/src/app/users/page.tsx`
  * `apps/dashboard/src/components/DataTable.tsx`
  * `apps/dashboard/src/components/Dialogs.tsx`
  * `apps/dashboard/src/components/ExtraQuestions.tsx`
  * `apps/dashboard/src/components/ForecastSection.tsx`
  * `apps/dashboard/src/components/FormResults.tsx`
  * `apps/dashboard/src/components/PrintableSlipsModal.tsx`
  * `apps/dashboard/src/components/RecordsPanel.tsx`
  * `apps/dashboard/src/components/RedeploymentSection.tsx`
  * `apps/dashboard/src/components/Shell.tsx`
  * `apps/dashboard/src/components/SriLankaExplorer.tsx`
  * `apps/dashboard/src/components/auth/MfaStep.tsx`
  * `apps/dashboard/src/components/sda/ProgrammeEntryManager.tsx`
  * `apps/dashboard/src/components/sda/SdaPage.tsx`
  * `apps/dashboard/src/components/sda/SdaReportView.tsx`
  * `apps/dashboard/src/context/AuthContext.tsx`
  * `apps/dashboard/src/lib/api.ts`
  * `apps/dashboard/src/lib/area-scope.ts`
  * `apps/dashboard/src/lib/draft-crypto.ts`
  * `apps/dashboard/src/lib/navigation.tsx`
  * `apps/dashboard/src/lib/pilot-csv.ts`
  * `apps/dashboard/src/lib/provinces.ts`
  * `apps/dashboard/src/lib/sda-report-export.ts`
  * `apps/dashboard/src/lib/sda.ts`
  * `apps/dashboard/src/lib/sidebar-state.ts`
  * `apps/dashboard/src/lib/utils.ts`
* **Mobile & Packages:**
  * `apps/mobile/lib/data/local/database.dart`
  * `apps/mobile/lib/data/local/secure_storage_service.dart`
  * `apps/mobile/lib/data/sync/area_download_service.dart`
  * `apps/mobile/lib/main.dart`
  * `apps/mobile/lib/providers/api_client_provider.dart`
  * `apps/mobile/lib/providers/area_download_provider.dart`
  * `apps/mobile/lib/providers/auth_provider.dart`
  * `apps/mobile/lib/providers/config_provider.dart`
  * `apps/mobile/lib/providers/connectivity_provider.dart`
  * `apps/mobile/lib/providers/database_provider.dart`
  * `apps/mobile/lib/providers/device_security_provider.dart`
  * `apps/mobile/lib/providers/duplicates_provider.dart`
  * `apps/mobile/lib/providers/permission_provider.dart`
  * `apps/mobile/lib/providers/sync_provider.dart`
  * `apps/mobile/lib/router/app_router.dart`
  * `apps/mobile/lib/screens/auth/add_email_screen.dart`
  * `apps/mobile/lib/screens/auth/change_password_screen.dart`
  * `apps/mobile/lib/screens/auth/forgot_password_screen.dart`
  * `apps/mobile/lib/screens/auth/login_screen.dart`
  * `apps/mobile/lib/screens/auth/mfa_panel.dart`
  * `apps/mobile/lib/screens/client/client_form_screen.dart`
  * `apps/mobile/lib/screens/client/consent_screen.dart`
  * `apps/mobile/lib/screens/client/extra_answers_dialog.dart`
  * `apps/mobile/lib/screens/client/pilot_questions.dart`
  * `apps/mobile/lib/screens/guard/app_lock_gate.dart`
  * `apps/mobile/lib/screens/guard/deactivated_screen.dart`
  * `apps/mobile/lib/screens/guard/permission_gate_screen.dart`
  * `apps/mobile/lib/screens/guard/platform_locked_screen.dart`
  * `apps/mobile/lib/screens/guard/splash_screen.dart`
  * `apps/mobile/lib/screens/guard/version_gate_screen.dart`
  * `apps/mobile/lib/screens/home/announcement_banner.dart`
  * `apps/mobile/lib/screens/home/home_screen.dart`
  * `apps/mobile/lib/screens/house/house_detail_screen.dart`
  * `apps/mobile/lib/screens/level4/add_house_screen.dart`
  * `apps/mobile/lib/screens/level4/choose_houses_screen.dart`
  * `apps/mobile/lib/screens/level4/gn_setup_screen.dart`
  * `apps/mobile/lib/screens/level4/team_duplicates_screen.dart`
  * `apps/mobile/lib/screens/level4/team_members_screen.dart`
  * `apps/mobile/lib/screens/level4/team_progress_screen.dart`
  * `apps/mobile/lib/screens/level4/team_records_screen.dart`
  * `apps/mobile/lib/screens/records/my_records_screen.dart`
  * `apps/mobile/lib/screens/sda/sda_offline.dart`
  * `apps/mobile/lib/screens/sda/sda_screens.dart`
  * `apps/mobile/lib/screens/settings/report_problem_screen.dart`
  * `apps/mobile/lib/screens/settings/settings_screen.dart`
  * `apps/mobile/lib/screens/settings/signed_in_devices_screen.dart`
  * `apps/mobile/lib/screens/settings/update_dialog.dart`
  * `apps/mobile/lib/screens/visits/revisits_screen.dart`
  * `apps/mobile/lib/screens/visits/visit_section.dart`
  * `apps/mobile/lib/services/announcement_store.dart`
  * `apps/mobile/lib/services/app_lock_service.dart`
  * `apps/mobile/lib/services/app_updater_service.dart`
  * `apps/mobile/lib/services/background_sync_service.dart`
  * `apps/mobile/lib/services/certificate_pinning.dart`
  * `apps/mobile/lib/services/device_command_service.dart`
  * `apps/mobile/lib/services/device_descriptor.dart`
  * `apps/mobile/lib/services/device_integrity_service.dart`
  * `apps/mobile/lib/services/device_integrity_signals.dart`
  * `apps/mobile/lib/services/diagnostics_outbox.dart`
  * `apps/mobile/lib/services/diagnostics_scrub.dart`
  * `apps/mobile/lib/services/diagnostics_service.dart`
  * `apps/mobile/lib/services/diagnostics_upload_service.dart`
  * `apps/mobile/lib/services/form_service.dart`
  * `apps/mobile/lib/services/install_id_service.dart`
  * `apps/mobile/lib/services/location_service.dart`
  * `apps/mobile/lib/services/offline_expiry.dart`
  * `apps/mobile/lib/services/offline_expiry_service.dart`
  * `apps/mobile/lib/services/permission_service.dart`
  * `apps/mobile/lib/services/security_service.dart`
  * `apps/mobile/lib/services/sync_engine.dart`
  * `apps/mobile/lib/services/tap_clock.dart`
  * `apps/mobile/lib/services/visit_reminders.dart`
  * `apps/mobile/lib/services/visit_service.dart`
  * `apps/mobile/lib/services/voice_engine.dart`
  * `apps/mobile/lib/widgets/voice_input.dart`
  * `packages/grs_core/lib/src/api/api_client.dart`
  * `packages/grs_ui/lib/src/widgets/grs_button.dart`

### Read in the migrations round (38)

* `apps/api/prisma/migrations/01_baseline_schema.sql`
* `apps/api/prisma/migrations/04_cron.sql`
* `apps/api/prisma/migrations/05_household_unassignments.sql`
* `apps/api/prisma/migrations/06_profile_assignments.sql`
* `apps/api/prisma/migrations/07_account_assignments.sql`
* `apps/api/prisma/migrations/08_gn_division_number_name_unique.sql`
* `apps/api/prisma/migrations/09_multi_gn_account_assignments.sql`
* `apps/api/prisma/migrations/10_user_sessions_activity.sql`
* `apps/api/prisma/migrations/11_duplicate_detection.sql`
* `apps/api/prisma/migrations/12_household_is_non_beneficiary.sql`
* `apps/api/prisma/migrations/13_sda_modules.sql`
* `apps/api/prisma/migrations/14_sda_programme_text.sql`
* `apps/api/prisma/migrations/15_access_log.sql`
* `apps/api/prisma/migrations/16_hard_delete.sql`
* `apps/api/prisma/migrations/17_sda_remove_entry_time.sql`
* `apps/api/prisma/migrations/18_security_hardening.sql`
* `apps/api/prisma/migrations/19_sync_keyset_indexes.sql`
* `apps/api/prisma/migrations/20_field_encryption_columns.sql`
* `apps/api/prisma/migrations/21_field_encryption_indexes.sql`
* `apps/api/prisma/migrations/22_sda_rls_dc.sql`
* `apps/api/prisma/migrations/23_user_action_log.sql`
* `apps/api/prisma/migrations/24_app_release_flavor.sql`
* `apps/api/prisma/migrations/25_device_commands.sql`
* `apps/api/prisma/migrations/26_client_diagnostics.sql`
* `apps/api/prisma/migrations/27_device_command_acks.sql`
* `apps/api/prisma/migrations/28_gps_back_checks.sql`
* `apps/api/prisma/migrations/29_back_check_no_action.sql`
* `apps/api/prisma/migrations/30_back_check_rounds.sql`
* `apps/api/prisma/migrations/31_back_check_return_reasons.sql`
* `apps/api/prisma/migrations/34_mfa_rls.sql`
* `apps/api/prisma/migrations/35_gn_targets.sql`
* `apps/api/prisma/migrations/36_pilot_forms.sql`
* `apps/api/prisma/migrations/37_sda_forms.sql`
* `apps/api/prisma/migrations/38_course_stream.sql`
* `apps/api/prisma/migrations/39_announcements.sql`
* `apps/api/prisma/migrations/40_household_reopened_at.sql`
* `apps/api/prisma/migrations/41_release_mandatory.sql`
* `apps/api/prisma/migrations/42_lookup_retired_at.sql`

### Read in the latest round (10)

* `apps/api/src/auth/device-diagnostics.service.ts`
* `apps/api/src/common/auth/role-matrix.ts`
* `apps/api/src/common/logging/sentry-scrubber.ts`
* `packages/grs_core/lib/src/duplicates.dart`
* `packages/grs_core/lib/src/models/auth_models.dart`
* `packages/grs_core/lib/src/models/client.dart`
* `packages/grs_core/lib/src/models/config_models.dart`
* `packages/grs_core/lib/src/models/household.dart`
* `packages/grs_core/lib/src/models/sync_models.dart`
* `packages/grs_core/lib/src/validators.dart`
* `apps/api/src/auth/device-info.ts`

### Partly read (2)

* `apps/api/src/jobs/export-formatters.ts`
* `apps/mobile/lib/data/local/canonical_lookups.dart`

### Not yet read (101)

* `apps/api/api/index.ts`
* `apps/api/eslint.config.mjs`
* `apps/api/prisma/seed_level4_and_houses.js`
* `apps/api/src/accounts/role-label.ts`
* `apps/api/src/announcements/announcement.dto.ts`
* `apps/api/src/app.controller.ts`
* `apps/api/src/app.service.ts`
* `apps/api/src/areas/districts.data.ts`
* `apps/api/src/auth/auth.types.ts`
* `apps/api/src/auth/current-user.decorator.ts`
* `apps/api/src/auth/roles.decorator.ts`
* `apps/api/src/back-checks/back-check.dto.ts`
* `apps/api/src/common/cache/cache.metrics.ts`
* `apps/api/src/common/cache/cache.types.ts`
* `apps/api/src/common/cache/fake-shared-store.ts`
* `apps/api/src/common/cache/index.ts`
* `apps/api/src/common/observability/metrics.controller.ts`
* `apps/api/src/common/observability/metrics.interceptor.ts`
* `apps/api/src/common/observability/metrics.ts`
* `apps/api/src/common/observability/request-context.ts`
* `apps/api/src/common/scope/scope.types.ts`
* `apps/api/src/common/security/origins.ts`
* `apps/api/src/common/util/errors.ts`
* `apps/api/src/duplicates/dto/duplicate.dto.ts`
* `apps/api/src/forms/form-answers.ts`
* `apps/api/src/forms/form.dto.ts`
* `apps/api/src/imports/dto/import.dto.ts`
* `apps/api/src/jobs/export-job.types.ts`
* `apps/api/src/lookups/lookup.data.ts`
* `apps/api/src/openapi/breaking-changes.ts`
* `apps/api/src/releases/release-manifest.interface.ts`
* `apps/api/src/sda/sda-context.service.ts`
* `apps/api/src/sda/sda-programmes.data.ts`
* `apps/api/src/sync/dto/sync-area.dto.ts`
* `apps/api/src/sync/dto/sync-changes.dto.ts`
* `apps/api/src/sync/sync-push-seal.ts`
* `apps/api/src/sync/sync-push.types.ts`
* `apps/dashboard/eslint.config.mjs`
* `apps/dashboard/next.config.ts`
* `apps/dashboard/src/app/layout.tsx`
* `apps/dashboard/src/components/ClientRoot.tsx`
* `apps/dashboard/src/components/DataEntryChrome.tsx`
* `apps/dashboard/src/components/HouseArt.tsx`
* `apps/dashboard/src/components/KPICard.tsx`
* `apps/dashboard/src/components/LanguageSwitch.tsx`
* `apps/dashboard/src/components/PageHeader.tsx`
* `apps/dashboard/src/components/PageHero.tsx`
* `apps/dashboard/src/components/PlatformLockedScreen.tsx`
* `apps/dashboard/src/components/SkillsArt.tsx`
* `apps/dashboard/src/components/T.tsx`
* `apps/dashboard/src/context/LanguageContext.tsx`
* `apps/dashboard/src/lib/admin-translations.ts`
* `apps/dashboard/src/lib/device-security.ts`
* `apps/dashboard/src/lib/formText.ts`
* `apps/dashboard/src/lib/sda-translations.ts`
* `apps/dashboard/src/lib/translations.ts`
* `apps/dashboard/worker/index.mjs`
* `apps/mobile/lib/config/api_endpoint_resolver.dart`
* `apps/mobile/lib/config/app_flavor.dart`
* `apps/mobile/lib/config/env.dart`
* `apps/mobile/lib/l10n/app_translations.dart`
* `apps/mobile/lib/l10n/l10n.dart`
* `apps/mobile/lib/providers/theme_provider.dart`
* `apps/mobile/lib/providers/updater_provider.dart`
* `apps/mobile/lib/widgets/l10n_text.dart`
* `apps/mobile/scripts/build_flavors.sh`
* `apps/mobile/scripts/build_voice_model.py`
* `packages/grs_core/lib/grs_core.dart`
* `packages/grs_core/lib/src/api/api_exception.dart`
* `packages/grs_core/lib/src/date_formatters.dart`
* `packages/grs_core/lib/src/dd_campaign/dd_campaign_constants.dart`
* `packages/grs_core/lib/src/grs_core_base.dart`
* `packages/grs_core/lib/src/models/area.dart`
* `apps/mobile/lib/models/device_models.dart`
* `packages/grs_core/lib/src/models/lookup_models.dart`
* `packages/grs_ui/lib/grs_ui.dart`
* `packages/grs_ui/lib/src/tokens/colors.dart`
* `packages/grs_ui/lib/src/tokens/motions.dart`
* `packages/grs_ui/lib/src/tokens/spacing.dart`
* `packages/grs_ui/lib/src/tokens/theme.dart`
* `packages/grs_ui/lib/src/tokens/typography.dart`
* `packages/grs_ui/lib/src/widgets/form_widgets.dart`
* `packages/grs_ui/lib/src/widgets/grs_card.dart`
* `packages/grs_ui/lib/src/widgets/grs_dropdown.dart`
* `packages/grs_ui/lib/src/widgets/grs_motion.dart`
* `packages/grs_ui/lib/src/widgets/grs_scaffold.dart`
* `packages/grs_ui/lib/src/widgets/grs_text_field.dart`
* `packages/grs_ui/lib/src/widgets/offline_banner.dart`
* `packages/grs_ui/lib/src/widgets/sync_badge.dart`
* `scripts/build_country_map.py`
* `scripts/check-migrations.mjs`
* `scripts/ci.sh`
* `scripts/export-pinned-ca.sh`
* `scripts/local-test-db.sh`
* `scripts/lock-gradle.sh`
* `scripts/release.sh`
* `scripts/security-scan.sh`
* `scripts/spikes/s1_cold_start_payload.ts`
* `scripts/sql/db-safety.sql`
* `scripts/sql/verify-rls.sql`

### Excluded: module files (26)

* `apps/api/src/accounts/account.module.ts`
* `apps/api/src/announcements/announcement.module.ts`
* `apps/api/src/app.module.ts`
* `apps/api/src/areas/area.module.ts`
* `apps/api/src/audit/audit.module.ts`
* `apps/api/src/auth/auth.module.ts`
* `apps/api/src/back-checks/back-check.module.ts`
* `apps/api/src/clients/client.module.ts`
* `apps/api/src/common/cache/cache.module.ts`
* `apps/api/src/common/scope/scope.module.ts`
* `apps/api/src/common/security/security.module.ts`
* `apps/api/src/config/app-config.module.ts`
* `apps/api/src/duplicates/duplicates.module.ts`
* `apps/api/src/email/email.module.ts`
* `apps/api/src/forms/form.module.ts`
* `apps/api/src/households/household.module.ts`
* `apps/api/src/imports/import.module.ts`
* `apps/api/src/jobs/jobs.module.ts`
* `apps/api/src/lookups/lookup.module.ts`
* `apps/api/src/prisma/prisma.module.ts`
* `apps/api/src/privacy/privacy.module.ts`
* `apps/api/src/releases/releases.module.ts`
* `apps/api/src/sda/sda.module.ts`
* `apps/api/src/stats/stats.module.ts`
* `apps/api/src/sync/sync.module.ts`
* `apps/api/src/visits/visit.module.ts`