-- Mass casualty incident (MCI) tables.
--
-- Deliberately SEPARATE tables rather than an incident_id column on the
-- existing ones, so MCI patients can never surface in the single-scenario
-- tools (recent lists, verbal tool, featured/popular cards, session resume).
-- sim_control.html / sim_patient.html switch to these with ?mode=mci.
--
-- mci_scenarios / mci_scenario_sim_timelines / mci_sim_sessions are created
-- LIKE their single-scenario counterparts, so they carry the same columns
-- AS OF THIS MIGRATION ONLY. A column later added to scenarios /
-- scenario_sim_timelines / sim_sessions must be added to its mci_* copy too,
-- or MCI mode breaks. See CLAUDE.md.

create table public.mci_incidents (
  id text primary key default gen_random_uuid()::text,
  title text not null default '',
  -- {description, mechanism, hazards[], dispatch, time_of_day, ...}
  scene jsonb not null default '{}'::jsonb,
  triage_system text not null default 'smart',
  -- [{slot, kind:'device'|'walking', summary, triage_expected, scenario_id|null, patient:{name,age,gender}}]
  roster jsonb not null default '[]'::jsonb,
  creator_uuid text,
  creator_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.mci_scenarios (like public.scenarios including all);
alter table public.mci_scenarios
  add column incident_id text references public.mci_incidents(id) on delete cascade,
  add column roster_slot integer;
create index mci_scenarios_incident_id_idx on public.mci_scenarios(incident_id);

create table public.mci_scenario_sim_timelines (like public.scenario_sim_timelines including all);
alter table public.mci_scenario_sim_timelines
  add constraint mci_scenario_sim_timelines_scenario_id_fkey
  foreign key (scenario_id) references public.mci_scenarios(id) on delete cascade;

create table public.mci_sim_sessions (like public.sim_sessions including all);
alter table public.mci_sim_sessions
  add constraint mci_sim_sessions_scenario_id_fkey
  foreign key (scenario_id) references public.mci_scenarios(id) on delete cascade,
  -- groups the sessions of one run of an incident (Phase 2)
  add column incident_session text;
create index mci_sim_sessions_incident_session_idx on public.mci_sim_sessions(incident_session);

-- Same open access as the single-scenario tables (training tool, not a
-- security boundary — anon key is client-side).
alter table public.mci_incidents enable row level security;
alter table public.mci_scenarios enable row level security;
alter table public.mci_scenario_sim_timelines enable row level security;
alter table public.mci_sim_sessions enable row level security;
create policy public_access on public.mci_incidents for all using (true) with check (true);
create policy public_access on public.mci_scenarios for all using (true) with check (true);
create policy public_access on public.mci_scenario_sim_timelines for all using (true) with check (true);
create policy public_access on public.mci_sim_sessions for all using (true) with check (true);

-- Live updates for the control page and patient iPads, same as sim_sessions
-- (including REPLICA IDENTITY FULL, which LIKE does not copy).
alter table public.mci_sim_sessions replica identity full;
alter publication supabase_realtime add table public.mci_sim_sessions;
