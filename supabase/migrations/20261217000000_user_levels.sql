-- User levels (Dec 2026): student / assessor / admin, room for more later.
--
-- profiles.role holds the access level. Existing accounts keep their value:
-- 'admin' stays admin and the older 'user' value is treated as assessor by
-- the site (see ACCESS_LEVELS in nav.js). New sign-ups start as 'student';
-- only an admin can change anyone's level. A student can ASK for assessor
-- access (role_request), which an admin approves or declines in Users.

alter table public.profiles alter column role set default 'student';
alter table public.profiles add column if not exists role_request text;
alter table public.profiles add column if not exists role_requested_at timestamptz;

-- Solo (student self-test) sessions: hidden from the "join a session" list
-- on sim_patient.html's front screen, since nobody else should join them.
alter table public.sim_sessions add column if not exists solo boolean not null default false;

create or replace function public.current_access_level()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_student()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'student' from public.profiles where id = auth.uid()), false);
$$;

-- Until now "Users can update own profile" let anyone set their own role,
-- including to admin. This keeps role in admin hands: a non-admin's insert is
-- forced to student, their updates can't touch role, and the only request
-- they can make is student -> assessor. Calls with no signed-in user (the
-- sign-up trigger, the service role, the dashboard) pass straight through.
create or replace function public.guard_profile_access_level()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      new.role_request := null;
      new.role_requested_at := null;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'student';
    new.role_request := null;
    new.role_requested_at := null;
    return new;
  end if;

  new.role := old.role;
  if new.role_request is distinct from old.role_request then
    if new.role_request is not null and (new.role_request <> 'assessor' or old.role <> 'student') then
      new.role_request := old.role_request;
      new.role_requested_at := old.role_requested_at;
    else
      new.role_requested_at := case when new.role_request is null then null else now() end;
    end if;
  else
    new.role_requested_at := old.role_requested_at;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_access_level on public.profiles;
create trigger guard_profile_access_level
  before insert or update on public.profiles
  for each row execute function public.guard_profile_access_level();

-- Students run Live Simulations only, so they can't add, change or delete
-- library content. Restrictive policies sit on top of the existing open ones,
-- so nobody else is affected. (Reads stay open: the patient devices read
-- scenarios with the public key, as before.)
do $$
declare t text; c text;
begin
  foreach t in array array['scenarios','mci_scenarios','mci_incidents','sim_config','scenario_corrections'] loop
    foreach c in array array['insert','update','delete'] loop
      execute format('drop policy if exists %I on public.%I', 'students_no_' || c, t);
      if c = 'insert' then
        execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (not public.is_student())', 'students_no_' || c, t);
      else
        execute format('create policy %I on public.%I as restrictive for %s to authenticated using (not public.is_student())', 'students_no_' || c, t, c);
      end if;
    end loop;
  end loop;
end $$;
