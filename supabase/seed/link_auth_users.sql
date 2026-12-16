-- After creating the demo people in Supabase Auth (Authentication > Users), link them by email.
-- Create: rajesh@sharmastores.example, ramesh@sharmastores.example, amit@sharmastores.example,
--         pooja@sharmastores.example, presenter@humsafar.example
update public.users u
set auth_user_id = a.id, password_hash = null
from auth.users a
where lower(a.email) = u.email;
