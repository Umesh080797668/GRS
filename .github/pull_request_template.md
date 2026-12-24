## Summary

<!-- What does this change do, and why? Link the issue / milestone task (e.g. M7.3). -->

## Type of change

- [ ] Bug fix
- [ ] Feature
- [ ] Refactor (no behaviour change)
- [ ] Database migration
- [ ] Security / hardening
- [ ] Documentation / tooling

## Affected areas

- [ ] API (`apps/api`)
- [ ] Dashboard (`apps/dashboard`)
- [ ] Mobile (`apps/mobile`, `packages/*`)
- [ ] CI / infrastructure

## How was this tested?

<!-- Commands run and results. Paste the relevant output or test names. -->

```text
pnpm ci:local
```

## Checklist

- [ ] `pnpm ci:local` is green (or any failure is pre-existing and listed below)
- [ ] New/changed behaviour has tests
- [ ] **Authorisation:** role/scope impact considered; `docs/ROLE_ENDPOINT_MATRIX.md` regenerated if endpoints changed
- [ ] **Data fields:** `docs/traceability.csv` updated (DB → DTO → model → widget → export)
- [ ] **Migrations:** follow expand/contract ([runbook](../docs/runbooks/zero-downtime-migrations.md)); RLS policies included for new tables
- [ ] **i18n:** all three languages (`en`, `si`, `ta`) updated for new strings
- [ ] **OpenAPI:** `openapi.json` and dashboard types regenerated if the contract changed
- [ ] No secrets, personal data or real beneficiary records in code, fixtures or screenshots
- [ ] `CHANGELOG.md` updated under **Unreleased**

## Risk & rollback

<!-- What could go wrong in production, and how do we roll back? -->

## Screenshots / evidence (UI changes)

<!-- Light and dark, and at least one non-English locale where relevant. -->
