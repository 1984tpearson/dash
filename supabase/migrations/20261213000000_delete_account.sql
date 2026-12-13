-- Delete-account support (Dec 2026). Additive only: nothing calls these until
-- the delete-account button ships, so this is safe to apply ahead of the code.
--
-- personal_details_archive: admin-only home for personal details copied off
-- publicly readable rows (see 20261213000100_hide_user_details.sql). Kept so
-- hiding them deleted nothing; Tim can empty it whenever he likes.
create table if not exists public.personal_details_archive (
  id           bigserial primary key,
  archived_at  timestamptz not null default now(),
  source_table text not null,
  source_id    text not null,
  person_uuid  text,
  details      jsonb not null
);
alter table public.personal_details_archive enable row level security;
drop policy if exists "admin read archive" on public.personal_details_archive;
create policy "admin read archive" on public.personal_details_archive
  for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.personal_details_archive from anon, authenticated;

-- Clears one user's personal details out of every table. Called only by the
-- delete-account edge function (service role), which then removes their
-- photos from storage and deletes the auth user (cascading profiles).
-- Shared content they made stays, unattributed: scenarios are a shared,
-- openly editable library, so deleting someone's scenarios would take them
-- away from everyone else too.
create or replace function public.delete_account_data(target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles where id = target and role = 'admin') then
    raise exception 'admin accounts cannot be deleted this way';
  end if;

  delete from public.scenario_favourites where user_id = target;
  update public.kq_feedback set rated_by = null where rated_by = target;
  update public.ai_usage_log set user_id = null, user_name = null where user_id = target;
  delete from public.quiz_players where user_id = target;      -- cascades quiz_answers
  delete from public.quiz_rooms where host_user_id = target;   -- cascades the room's players/questions/answers
  update public.featured_case_blurbs set generated_by = null where generated_by = target;
  update public.popular_case_blurbs set generated_by = null where generated_by = target;
  delete from public.active_sessions where assessor_uuid = target::text;
  update public.sim_config set updated_by = null where updated_by = target::text;

  update public.scenarios
     set creator_uuid = null, creator_name = null, creator_avatar_url = null, creator_role = null, creator_level = null
   where creator_uuid = target::text;
  update public.mci_scenarios
     set creator_uuid = null, creator_name = null, creator_avatar_url = null, creator_role = null, creator_level = null
   where creator_uuid = target::text;
  update public.mci_incidents set creator_uuid = null, creator_name = null where creator_uuid = target::text;
  update public.scenario_corrections
     set corrected_by_uuid = null, corrected_by_name = null, corrected_by_svcnum = null
   where corrected_by_uuid = target::text;

  delete from public.personal_details_archive where person_uuid = target::text;
  delete from public.profiles where id = target;
end;
$$;
revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;
