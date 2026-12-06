-- Dedicated PostgREST identity for tokens issued to the Compass assistant.
create role compass_mcp_reader nologin;
grant compass_mcp_reader to authenticator;
grant usage on schema public to compass_mcp_reader;
grant usage on schema auth to compass_mcp_reader;
grant select (user_id, timezone, dev_day_offset) on public.profiles to compass_mcp_reader;
grant select (user_id, id, type, status, title) on public.quests to compass_mcp_reader;
grant select (user_id, id, quest_id, title, day) on public.today_next_steps to compass_mcp_reader;
create policy mcp_profile_read on public.profiles for select to compass_mcp_reader
  using (user_id = (select auth.uid()));
create policy mcp_quest_read on public.quests for select to compass_mcp_reader
  using (user_id = (select auth.uid()) and type = 'main' and status = 'active');
create policy mcp_step_read on public.today_next_steps for select to compass_mcp_reader
  using (user_id = (select auth.uid()));

-- Deployment-specific client IDs and canonical HTTPS resource URLs.
create schema if not exists compass_private;
create table compass_private.mcp_clients (client_id uuid primary key, resource text not null);
grant usage on schema compass_private to supabase_auth_admin;
grant select on compass_private.mcp_clients to supabase_auth_admin;

create function public.compass_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  claims jsonb := event->'claims';
  target text;
begin
  if claims->>'client_id' is null then return event; end if;
  select resource into strict target from compass_private.mcp_clients
    where client_id = (claims->>'client_id')::uuid;
  claims := claims || jsonb_build_object('role', 'compass_mcp_reader', 'aud', target);
  return jsonb_set(event, '{claims}', claims);
end;
$$;
revoke all on function public.compass_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.compass_access_token_hook(jsonb) to supabase_auth_admin;
