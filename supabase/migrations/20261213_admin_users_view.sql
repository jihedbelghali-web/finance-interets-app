-- Vue/RPC d'administration strictement réservée à l'administrateur
create or replace function public.get_registered_users()
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if coalesce(lower(auth.jwt() ->> 'email'), '') <> lower('jihedbelghali@gmail.com') then
    raise exception 'Accès refusé';
  end if;

  return query
  select
    u.id,
    u.email::text,
    u.created_at,
    u.last_sign_in_at
  from auth.users as u
  order by u.created_at desc;
end;
$$;

revoke all on function public.get_registered_users() from public;
grant execute on function public.get_registered_users() to authenticated;
