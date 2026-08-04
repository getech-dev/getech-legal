alter table pilot_workspaces add column if not exists storage_slug text;

update pilot_workspaces
   set storage_slug = case
     when slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80 then slug
     else 'client-' || replace(id::text, '-', '')
   end
 where storage_slug is null;

-- This is the stable storage identity for the existing NYC pilot. Display names
-- can change independently without moving or orphaning stored objects.
update pilot_workspaces
   set storage_slug = 'chukwuemeka-cok'
 where slug = 'cok-pilot'
   and storage_slug in ('cok-pilot', 'chukwuemeka-cok');

alter table pilot_workspaces alter column storage_slug set not null;

create unique index if not exists pilot_workspaces_storage_slug_idx
  on pilot_workspaces (storage_slug);

alter table pilot_workspaces drop constraint if exists pilot_workspaces_storage_slug_format;
alter table pilot_workspaces add constraint pilot_workspaces_storage_slug_format
  check (
    length(storage_slug) between 1 and 80
    and storage_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  );
