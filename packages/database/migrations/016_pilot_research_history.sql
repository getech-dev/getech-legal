create table if not exists pilot_research_history (
  id uuid not null,
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  question text not null check (char_length(question) between 12 and 20000),
  record jsonb not null,
  occurred_at timestamptz not null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id, id)
);

create index if not exists pilot_research_history_owner_time_idx
  on pilot_research_history (workspace_id, user_id, occurred_at desc);

create index if not exists pilot_research_history_expiry_idx
  on pilot_research_history (expires_at);

comment on table pilot_research_history is
  'Per-user pilot research history. Full questions and outputs are server-side, never browser storage; expired rows are not returned.';

alter table pilot_users
  add column if not exists research_output_structure text not null default 'creac'
  check (research_output_structure in ('creac', 'irac'));

-- Apply with the schema-owning migration role (getech_owner in the current
-- deployment), not the least-privilege legal_app runtime role: PostgreSQL
-- requires table ownership for the ALTER TABLE above.
--
-- Rollback (rehearsed transactionally against the certification database):
-- alter table pilot_users drop column if exists research_output_structure;
-- drop table if exists pilot_research_history;
