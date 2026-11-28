-- Migration: per-member shared interest/withdrawal day.
-- Run once in the Supabase SQL editor on an EXISTING project (fresh installs
-- already get this column from schema.sql).
--
-- After running this, each member needs a day set in the app (Member detail
-- -> Collection day). Setting it regenerates that member's future unpaid
-- interest on the shared day. Already-collected interest is never touched.

alter table family_members add column if not exists interest_day smallint;

alter table family_members add constraint family_members_interest_day_range check (interest_day between 1 and 31);
