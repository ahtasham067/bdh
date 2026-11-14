-- Delivery time slots and days off, set by the admin (Store → Delivery times, Store → Days off) and
-- applied by the backend (lib/delivery-slots.ts, lib/server/backend/schedule.ts).
--
-- * delivery_slots: [{start, end, enabled}], "HH:MM" in the shop's time (Asia/Karachi). The default is
--   the two slots the shop had before they could be set, so nothing changes until the admin does.
-- * delivery_lead_minutes: how long before a slot starts customers must order (the old rule: 60).
-- * closed_weekdays: weekdays the shop takes no orders and delivers nothing, 0 = Sunday … 6 = Saturday;
--   weekly_closure_message is what customers are told on them.
-- * closure_dates: [{date: "YYYY-MM-DD", reason}], single days off.
--
-- Expand only: the code already deployed doesn't read these columns.

alter table public.store_settings
  add column delivery_slots jsonb not null
    default '[{"start": "11:00", "end": "12:00", "enabled": true}, {"start": "15:00", "end": "16:00", "enabled": true}]'::jsonb,
  add column delivery_lead_minutes integer not null default 60,
  add column closed_weekdays jsonb not null default '[]'::jsonb,
  add column closure_dates jsonb not null default '[]'::jsonb,
  add column weekly_closure_message text,
  add constraint store_settings_delivery_slots_check check (jsonb_typeof(delivery_slots) = 'array'),
  add constraint store_settings_delivery_lead_minutes_check check (delivery_lead_minutes between 0 and 1440),
  add constraint store_settings_closed_weekdays_check check (jsonb_typeof(closed_weekdays) = 'array'),
  add constraint store_settings_closure_dates_check check (jsonb_typeof(closure_dates) = 'array'),
  add constraint store_settings_weekly_closure_message_check check (char_length(weekly_closure_message) <= 200);
