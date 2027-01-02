-- Export approval (roadmap 1), step 1 of 2: new job statuses.
-- Kept apart from migration 55 because PostgreSQL cannot use a new enum value in the transaction that adds it.
-- Run this file outside a transaction block.
ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'pending_approval';
ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'rejected';
