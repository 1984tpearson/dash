-- Hide people's details from public view (Dec 2026).
-- Run straight AFTER the matching site code is live on main: the code no
-- longer reads or writes any of these columns, and expects private photos.
-- (Run before it, the live site still works, but shows "Unknown" creators and
-- broken profile photos until the code catches up.)
--
-- scenarios, mci_scenarios, mci_incidents, scenario_corrections and sim_config
-- are readable by anyone with the public key, so the copies of people's
-- names, photos, roles/levels, service numbers and emails on them are moved
-- into the admin-only personal_details_archive, blanked, and kept blank by a
-- trigger. profiles (own row / admin only) stays the one place they live.

-- 1. Archive (nothing is deleted).
insert into public.personal_details_archive (source_table, source_id, person_uuid, details)
select 'scenarios', id, creator_uuid,
       jsonb_strip_nulls(jsonb_build_object('creator_name', nullif(creator_name, ''), 'creator_avatar_url', nullif(creator_avatar_url, ''),
                                            'creator_role', nullif(creator_role, ''), 'creator_level', nullif(creator_level, '')))
  from public.scenarios
 where coalesce(creator_name, '') <> '' or coalesce(creator_avatar_url, '') <> '' or coalesce(creator_role, '') <> '' or coalesce(creator_level, '') <> '';
insert into public.personal_details_archive (source_table, source_id, person_uuid, details)
select 'mci_scenarios', id, creator_uuid,
       jsonb_strip_nulls(jsonb_build_object('creator_name', nullif(creator_name, ''), 'creator_avatar_url', nullif(creator_avatar_url, ''),
                                            'creator_role', nullif(creator_role, ''), 'creator_level', nullif(creator_level, '')))
  from public.mci_scenarios
 where coalesce(creator_name, '') <> '' or coalesce(creator_avatar_url, '') <> '' or coalesce(creator_role, '') <> '' or coalesce(creator_level, '') <> '';
insert into public.personal_details_archive (source_table, source_id, person_uuid, details)
select 'mci_incidents', id, creator_uuid, jsonb_build_object('creator_name', creator_name)
  from public.mci_incidents where coalesce(creator_name, '') <> '';
insert into public.personal_details_archive (source_table, source_id, person_uuid, details)
select 'scenario_corrections', id::text, corrected_by_uuid,
       jsonb_strip_nulls(jsonb_build_object('corrected_by_name', nullif(corrected_by_name, ''), 'corrected_by_svcnum', nullif(corrected_by_svcnum, '')))
  from public.scenario_corrections where coalesce(corrected_by_name, '') <> '' or coalesce(corrected_by_svcnum, '') <> '';
insert into public.personal_details_archive (source_table, source_id, person_uuid, details)
select 'sim_config', c.section_key, p.id::text, jsonb_build_object('updated_by', c.updated_by)
  from public.sim_config c left join public.profiles p on p.email = c.updated_by
 where c.updated_by like '%@%';

-- 2. Blank. scenarios_updated_at is paused for the scenarios update so this
-- doesn't bump every updated_at (which would also invalidate every cached
-- sim timeline, keyed on it, and cost a regeneration each).
alter table public.scenarios disable trigger scenarios_updated_at;
update public.scenarios set creator_name = null, creator_avatar_url = null, creator_role = null, creator_level = null
 where creator_name is not null or creator_avatar_url is not null or creator_role is not null or creator_level is not null;
alter table public.scenarios enable trigger scenarios_updated_at;
update public.mci_scenarios set creator_name = null, creator_avatar_url = null, creator_role = null, creator_level = null
 where creator_name is not null or creator_avatar_url is not null or creator_role is not null or creator_level is not null;
update public.mci_incidents set creator_name = null where creator_name is not null;
update public.scenario_corrections set corrected_by_name = null, corrected_by_svcnum = null
 where corrected_by_name is not null or corrected_by_svcnum is not null;
update public.sim_config set updated_by = null where updated_by like '%@%';

-- 3. Keep them blank, whatever an old cached page or anyone holding the
-- public key sends. Columns are kept (not dropped) so an old page's insert
-- doesn't fail outright.
create or replace function public.strip_shared_row_personal_details()
returns trigger
language plpgsql
as $$
begin
  if tg_table_name in ('scenarios', 'mci_scenarios') then
    new.creator_name := null; new.creator_avatar_url := null; new.creator_role := null; new.creator_level := null;
  elsif tg_table_name = 'mci_incidents' then
    new.creator_name := null;
  elsif tg_table_name = 'scenario_corrections' then
    new.corrected_by_name := null; new.corrected_by_svcnum := null;
  elsif tg_table_name = 'sim_config' then
    if new.updated_by like '%@%' then new.updated_by := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists strip_personal_details on public.scenarios;
create trigger strip_personal_details before insert or update on public.scenarios
  for each row execute function public.strip_shared_row_personal_details();
drop trigger if exists strip_personal_details on public.mci_scenarios;
create trigger strip_personal_details before insert or update on public.mci_scenarios
  for each row execute function public.strip_shared_row_personal_details();
drop trigger if exists strip_personal_details on public.mci_incidents;
create trigger strip_personal_details before insert or update on public.mci_incidents
  for each row execute function public.strip_shared_row_personal_details();
drop trigger if exists strip_personal_details on public.scenario_corrections;
create trigger strip_personal_details before insert or update on public.scenario_corrections
  for each row execute function public.strip_shared_row_personal_details();
drop trigger if exists strip_personal_details on public.sim_config;
create trigger strip_personal_details before insert or update on public.sim_config
  for each row execute function public.strip_shared_row_personal_details();

-- 4. Private profile photos. The site now shows them through short-lived
-- signed links (AVNav.avatarSrc): you can sign your own, an admin anyone's.
update storage.buckets set public = false where id = 'avatars';
drop policy if exists "Avatar images are publicly accessible" on storage.objects;
drop policy if exists "Own avatar readable, admins read all" on storage.objects;
create policy "Own avatar readable, admins read all" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (auth.uid())::text or public.is_admin()));
