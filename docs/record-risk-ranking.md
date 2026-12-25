# Record risk ranking (Decision D16)

Ranks records, not agents. Computed when the list is opened; nothing is stored until a supervisor acts.
The score is the sum of the points below, capped at 100.

| Reason | Points | Rule |
| --- | --- | --- |
| `duplicate_probable` / `duplicate_possible` | 40 / 25 | Open pair in the duplicate queue |
| `mock_location` | 35 | Phone reported a mock provider |
| `copied_answers` | 25 | Same collector, age and answers in 5+ houses |
| `rapid_entry` | 20 | Two houses saved under 60 s apart on a phone |
| `shared_phone` | 20 | Same number in 3+ houses |
| `shared_spot` / `far_from_household` | 20 | See `privacy/gps-verification.md` |
| `age_education` | 15 | Degree recorded under age 19 |
| `no_location` / `missing_answers` / `low_accuracy` | 10 / 10 / 5 | |

Weights and thresholds are untested starting values (`apps/api/src/back-checks/risk.ts`). After the pilot, compare
"needs correction" results by reason, and use the random back-check sample to see what the rules miss.

Limits: the newest 2000 records in scope from 14 days are compared and the top 100 shown. `rapid_entry` uses the
phone's clock, and editing a record resets that time.
