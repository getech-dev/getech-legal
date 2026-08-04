create table if not exists research_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  object_key text not null unique,
  original_name text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  sha256 text not null,
  extracted_text text not null default '',
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create index if not exists research_attachments_owner_idx
  on research_attachments (workspace_id, user_id, created_at desc);

create index if not exists research_attachments_expiry_idx
  on research_attachments (expires_at);
