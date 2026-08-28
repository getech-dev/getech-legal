-- Allow ILAC alongside IRAC and CREAC.
--
-- ILAC is Issue, Law, Application, Conclusion — the variation where "Law"
-- covers statute and case law together rather than a single rule. It is the
-- form commonly taught and expected in the UK, and this engine already serves
-- UK matters, so a lawyer there could not previously ask for the organisation
-- their own firm uses.
--
-- 016 pinned the column to ('creac', 'irac') with a CHECK, so without this a
-- preference of 'ilac' fails at the database rather than in validation.

alter table pilot_users
  drop constraint if exists pilot_users_research_output_structure_check;

alter table pilot_users
  add constraint pilot_users_research_output_structure_check
  check (research_output_structure in ('creac', 'irac', 'ilac'));
