-- Six more Indian languages: Marathi, Gujarati, Bengali, Tamil, Telugu and Kannada.
--
-- Only needed in Supabase mode. Demo mode keeps people in memory and needs nothing.
-- Run it yourself in the Supabase SQL editor; nothing in the app runs migrations.

begin;

alter table public.users drop constraint if exists users_language_check;
alter table public.users
  add constraint users_language_check
  check (language in ('en', 'hi', 'hinglish', 'mr', 'gu', 'bn', 'ta', 'te', 'kn'));

commit;
