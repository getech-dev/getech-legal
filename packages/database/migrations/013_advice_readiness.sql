-- Server-enforced foundation for supervised legal advice.
-- Nothing in this migration enables advice: every workspace defaults to
-- research-only and an artifact cannot be approved without all hard gates.

alter table pilot_workspaces
  add column if not exists legal_capability text not null default 'research-only'
  check (legal_capability in ('research-only', 'assistance', 'supervised-advice'));

alter table clients add column if not exists workspace_id uuid references pilot_workspaces(id) on delete restrict;
alter table matters add column if not exists workspace_id uuid references pilot_workspaces(id) on delete restrict;
alter table matters add column if not exists forum text;
alter table matters add column if not exists practice_cell text;
alter table matters add column if not exists risk_tier text check (risk_tier in ('standard', 'high', 'critical'));
alter table matters add column if not exists legally_relevant_date date;

create index if not exists clients_workspace_idx on clients(workspace_id);
create index if not exists matters_workspace_idx on matters(workspace_id);

create table if not exists professional_credentials (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  regulator text not null,
  credential_identifier text not null,
  jurisdiction text not null,
  status text not null check (status in ('pending', 'verified', 'expired', 'suspended', 'unknown')),
  effective_at date,
  expires_at date,
  verified_at timestamptz,
  verification_source text,
  verification_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (regulator, credential_identifier, jurisdiction),
  unique (id, workspace_id, user_id)
);

create table if not exists reviewer_entitlements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  credential_id uuid not null references professional_credentials(id) on delete restrict,
  jurisdiction text not null,
  practice_cell text not null,
  max_risk_tier text not null check (max_risk_tier in ('standard', 'high', 'critical')),
  status text not null default 'active' check (status in ('active', 'suspended', 'expired')),
  effective_at timestamptz not null default now(),
  expires_at timestamptz,
  granted_by uuid references pilot_users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (granted_by is null or granted_by <> user_id),
  unique (workspace_id, user_id, jurisdiction, practice_cell, max_risk_tier)
);

create index if not exists reviewer_entitlement_lookup_idx
  on reviewer_entitlements(workspace_id, user_id, jurisdiction, practice_cell, status);

create table if not exists matter_conflict_checks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  matter_id uuid not null references matters(id) on delete cascade,
  party_set_hash text not null,
  status text not null check (status in ('pending', 'cleared', 'blocked', 'waived', 'superseded')),
  checked_by uuid references pilot_users(id) on delete restrict,
  rationale text,
  checked_at timestamptz,
  expires_at timestamptz,
  supersedes_id uuid references matter_conflict_checks(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, workspace_id, matter_id)
);

create index if not exists conflict_current_idx
  on matter_conflict_checks(workspace_id, matter_id, created_at desc);

create table if not exists advice_artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  matter_id uuid not null references matters(id) on delete restrict,
  research_run_id uuid references research_evidence_runs(id) on delete restrict,
  jurisdiction text not null,
  practice_cell text not null,
  risk_tier text not null check (risk_tier in ('standard', 'high', 'critical')),
  state text not null default 'draft' check (state in (
    'draft', 'research-blocked', 'conflict-blocked', 'fact-review',
    'legal-review', 'changes-requested', 'approved', 'deliverable',
    'delivered', 'corrected', 'superseded'
  )),
  version integer not null default 1 check (version > 0),
  content jsonb not null,
  artifact_hash text not null,
  critical_missing_facts text[] not null default '{}',
  material_provider_failures text[] not null default '{}',
  receipt_complete boolean not null default false,
  created_by uuid not null references pilot_users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id, matter_id),
  unique (id, artifact_hash)
);

create index if not exists advice_artifact_matter_idx
  on advice_artifacts(workspace_id, matter_id, created_at desc);

create table if not exists advice_artifact_propositions (
  artifact_id uuid not null references advice_artifacts(id) on delete cascade,
  proposition_id text not null,
  load_bearing boolean not null default true,
  verification_state text not null check (verification_state in ('incomplete', 'provisional', 'passage-supported', 'verified')),
  verification_receipt jsonb not null default '{}'::jsonb,
  primary key (artifact_id, proposition_id)
);

create table if not exists advice_artifact_deadlines (
  artifact_id uuid not null references advice_artifacts(id) on delete cascade,
  deadline_id text not null,
  material boolean not null default true,
  state text not null check (state in ('computed-pending-review', 'verified', 'conflicting-rules', 'uncomputable', 'unknown')),
  calculation_trace jsonb not null default '{}'::jsonb,
  primary key (artifact_id, deadline_id)
);

create table if not exists advice_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  artifact_id uuid not null,
  artifact_hash text not null,
  reviewer_user_id uuid not null references pilot_users(id) on delete restrict,
  reviewer_entitlement_id uuid not null references reviewer_entitlements(id) on delete restrict,
  decision text not null check (decision in ('approved', 'changes-requested', 'rejected')),
  rationale text not null,
  created_at timestamptz not null default now(),
  foreign key (artifact_id, artifact_hash) references advice_artifacts(id, artifact_hash) on delete restrict
);

create index if not exists advice_approval_artifact_idx on advice_approvals(artifact_id, created_at desc);

create table if not exists advice_transition_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  artifact_id uuid not null references advice_artifacts(id) on delete restrict,
  actor_user_id uuid not null references pilot_users(id) on delete restrict,
  from_state text,
  to_state text not null,
  reason text,
  artifact_hash text not null,
  created_at timestamptz not null default now()
);

create or replace function prevent_advice_audit_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'Advice approval and transition records are append-only';
end;
$$;

drop trigger if exists advice_approvals_append_only on advice_approvals;
create trigger advice_approvals_append_only before update or delete on advice_approvals
for each row execute function prevent_advice_audit_mutation();

drop trigger if exists advice_transitions_append_only on advice_transition_events;
create trigger advice_transitions_append_only before update or delete on advice_transition_events
for each row execute function prevent_advice_audit_mutation();

create or replace function approve_advice_artifact(
  p_artifact_id uuid,
  p_reviewer_user_id uuid,
  p_entitlement_id uuid,
  p_rationale text
) returns uuid language plpgsql as $$
declare
  a advice_artifacts%rowtype;
  e reviewer_entitlements%rowtype;
  c professional_credentials%rowtype;
  approval_id uuid;
  workspace_capability text;
  risk_required integer;
  risk_allowed integer;
begin
  select * into a from advice_artifacts where id = p_artifact_id for update;
  if not found then raise exception 'Advice artifact not found'; end if;
  if a.state <> 'legal-review' then raise exception 'Advice artifact is not awaiting legal review'; end if;
  if nullif(trim(p_rationale), '') is null then raise exception 'Approval rationale is required'; end if;

  select legal_capability into workspace_capability from pilot_workspaces where id = a.workspace_id;
  if workspace_capability <> 'supervised-advice' then raise exception 'Workspace is not enabled for supervised advice'; end if;

  if not exists (
    select 1 from matter_conflict_checks x
     where x.workspace_id = a.workspace_id and x.matter_id = a.matter_id
       and x.status in ('cleared', 'waived')
       and (x.expires_at is null or x.expires_at > now())
       and not exists (
         select 1 from matter_conflict_checks newer
          where newer.workspace_id=x.workspace_id and newer.matter_id=x.matter_id
            and newer.created_at > x.created_at
       )
  ) then raise exception 'Active conflict clearance is required'; end if;

  if a.research_run_id is null or not a.receipt_complete then raise exception 'Complete research receipt is required'; end if;
  if cardinality(a.critical_missing_facts) > 0 then raise exception 'Critical missing facts remain'; end if;
  if cardinality(a.material_provider_failures) > 0 then raise exception 'Material provider failures remain'; end if;
  if not exists (select 1 from advice_artifact_propositions p where p.artifact_id=a.id and p.load_bearing) then
    raise exception 'At least one load-bearing proposition is required';
  end if;
  if exists (select 1 from advice_artifact_propositions p where p.artifact_id=a.id and p.load_bearing and p.verification_state <> 'verified') then
    raise exception 'Every load-bearing proposition must be verified';
  end if;
  if exists (select 1 from advice_artifact_deadlines d where d.artifact_id=a.id and d.material and d.state <> 'verified') then
    raise exception 'Every material deadline must be verified';
  end if;

  select * into e from reviewer_entitlements where id=p_entitlement_id for share;
  if not found or e.workspace_id<>a.workspace_id or e.user_id<>p_reviewer_user_id or e.status<>'active'
     or e.jurisdiction<>a.jurisdiction or e.practice_cell<>a.practice_cell
     or (e.expires_at is not null and e.expires_at<=now()) then
    raise exception 'Reviewer entitlement does not cover this advice cell';
  end if;
  select * into c from professional_credentials where id=e.credential_id for share;
  if not found or c.workspace_id<>a.workspace_id or c.user_id<>p_reviewer_user_id or c.status<>'verified'
     or (c.effective_at is not null and c.effective_at>current_date)
     or (c.expires_at is not null and c.expires_at<current_date) then
    raise exception 'Reviewer credential is not active and verified';
  end if;

  risk_required := case a.risk_tier when 'standard' then 1 when 'high' then 2 else 3 end;
  risk_allowed := case e.max_risk_tier when 'standard' then 1 when 'high' then 2 else 3 end;
  if risk_allowed < risk_required then raise exception 'Reviewer risk entitlement is insufficient'; end if;

  insert into advice_approvals(workspace_id,artifact_id,artifact_hash,reviewer_user_id,reviewer_entitlement_id,decision,rationale)
  values(a.workspace_id,a.id,a.artifact_hash,p_reviewer_user_id,e.id,'approved',p_rationale)
  returning id into approval_id;
  update advice_artifacts set state='approved', updated_at=now() where id=a.id;
  insert into advice_transition_events(workspace_id,artifact_id,actor_user_id,from_state,to_state,reason,artifact_hash)
  values(a.workspace_id,a.id,p_reviewer_user_id,'legal-review','approved',p_rationale,a.artifact_hash);
  return approval_id;
end;
$$;

comment on function approve_advice_artifact is
  'Fail-closed server-side approval. UI state cannot bypass conflicts, verified law, deadlines, receipt, or reviewer entitlement.';
