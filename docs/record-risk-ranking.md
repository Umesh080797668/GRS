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

## Back-check rounds (Decision D17)
A round covers the records the server received since the area's previous round (the first covers 14 days,
or all earlier records if those 14 days are empty).

- **Random arm** (default 10): drawn uniformly from every record in the period, flagged or not. Only this arm
  gives the accuracy estimate.
- **Risk arm** (default 10): the highest-ranked records not already drawn. These are picked to find problems, so
  their error rate says nothing about records in general.

Estimate: `confirmed / (confirmed + needs_correction)` with a 95% Wilson interval. Rounds are pooled, weighted by
their record counts (the pooled interval is an approximation). "Could not reach" is left out of the rate; the API also
returns bounds that count unverified records all wrong or all right. A deleted sample record stays in its round.

For the figure to stay honest: finish every random check, and check all records the same way.
Limits: it covers records collected by someone other than the supervisor, in that supervisor's area. A checker can
often tell which picks are random (they may show no reason). Ten records give a wide interval.
