-- Fonction RPC d'administration : lecture seule du workspace d'un utilisateur
create or replace function public.get_user_workspace_admin(target_user_id uuid)
returns table (
  data jsonb,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(lower(auth.jwt() ->> 'email'), '') <> lower('jihedbelghali@gmail.com') then
    raise exception 'Accès refusé';
  end if;

  return query
  select
    w.data,
    w.updated_at
  from public.user_workspaces as w
  where w.user_id = target_user_id;
end;
$$;

revoke all on function public.get_user_workspace_admin(uuid) from public;
grant execute on function public.get_user_workspace_admin(uuid) to authenticated;
