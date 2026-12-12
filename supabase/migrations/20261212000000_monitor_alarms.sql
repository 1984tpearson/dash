-- Patient-monitor alarms: the limits the crew set on the device and the log of
-- alarms, pauses and switch-offs, for the debrief. Written only by the patient
-- device showing the monitor (sim_patient.html), read by sim_control.html's
-- debrief. Shape: {"limits": {...}, "log": [{"atMin": 1.2, "kind": "alarm", ...}]}
-- — see monitor_alarms.js.
--
-- Added to mci_sim_sessions too: it was created LIKE sim_sessions, which copies
-- columns once, so every new sim_sessions column needs its MCI copy.
alter table public.sim_sessions add column if not exists monitor_alarms jsonb;
alter table public.mci_sim_sessions add column if not exists monitor_alarms jsonb;
