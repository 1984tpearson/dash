-- Per-incident scene map: the training venue as a resizable room box with
-- each roster patient placed in it. Shape:
--   { "room": { "w": 0..1, "h": 0..1 },        -- fraction of the map area
--     "pos":  { "<slot>": { "x": 0..1, "y": 0..1 } } }  -- fraction of the room
-- Keyed by roster slot. Null until the controller first opens the map.
alter table public.mci_incidents add column if not exists scene_map jsonb;
