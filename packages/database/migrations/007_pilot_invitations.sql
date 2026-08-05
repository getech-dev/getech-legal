create table if not exists pilot_operation_nonces (
  nonce text primary key check (nonce ~ '^[A-Za-z0-9_-]{32,128}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists pilot_operation_nonces_expiry_idx
  on pilot_operation_nonces (expires_at);

alter table pilot_users drop constraint if exists pilot_users_status_check;
alter table pilot_users add constraint pilot_users_status_check
  check (status in ('invited', 'active', 'suspended'));

create table if not exists pilot_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  token_hash char(64) not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists pilot_invitations_one_open_per_user_idx
  on pilot_invitations (user_id)
  where accepted_at is null and revoked_at is null;

create index if not exists pilot_invitations_expiry_idx
  on pilot_invitations (expires_at)
  where accepted_at is null and revoked_at is null;
