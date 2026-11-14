-- The shop's opening hours, set by the admin (Store → Store hours) and shown on every page that names
-- them (the visit cards, the product page, the contact page, the FAQ, llms.txt, the structured data):
-- one timetable for all the outlets. Seven days, 0 = Sunday … 6 = Saturday, each with at most two
-- ranges {open, close} ("HH:MM", the shop's time); none means closed that day. Checked by
-- lib/store-hours.ts. The default is the hours the site showed before they could be set.
--
-- Expand only: the code already deployed doesn't read this column.

alter table public.store_settings
  add column store_hours jsonb not null default '[
    {"day": 0, "ranges": [{"open": "08:00", "close": "21:00"}]},
    {"day": 1, "ranges": [{"open": "08:00", "close": "21:00"}]},
    {"day": 2, "ranges": [{"open": "08:00", "close": "21:00"}]},
    {"day": 3, "ranges": [{"open": "08:00", "close": "21:00"}]},
    {"day": 4, "ranges": [{"open": "08:00", "close": "21:00"}]},
    {"day": 5, "ranges": [{"open": "08:00", "close": "11:00"}, {"open": "15:00", "close": "21:00"}]},
    {"day": 6, "ranges": [{"open": "08:00", "close": "21:00"}]}
  ]'::jsonb,
  add constraint store_settings_store_hours_check check (jsonb_typeof(store_hours) = 'array' and jsonb_array_length(store_hours) = 7);
