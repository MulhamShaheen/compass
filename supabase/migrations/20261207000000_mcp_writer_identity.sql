-- A fresh OAuth registration requires separate consent even for existing readers.
create role compass_mcp_writer nologin inherit;
grant compass_mcp_reader to compass_mcp_writer;
grant compass_mcp_writer to authenticator;

alter table compass_private.mcp_clients
  add column completion_client boolean not null default false;

-- Changing a registered client's capability would upgrade existing refresh tokens.
create function compass_private.keep_mcp_client_capability() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.completion_client is distinct from old.completion_client or new.client_id <> old.client_id then
    raise exception 'Register a fresh OAuth client for a different capability';
  end if;
  return new;
end $$;
create trigger keep_mcp_client_capability before update on compass_private.mcp_clients
  for each row execute function compass_private.keep_mcp_client_capability();

create or replace function public.compass_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  claims jsonb := event->'claims';
  client compass_private.mcp_clients;
begin
  if claims->>'client_id' is null then return event; end if;
  select * into strict client from compass_private.mcp_clients
    where client_id = (claims->>'client_id')::uuid;
  claims := claims || jsonb_build_object('aud', client.resource, 'role',
    case when client.completion_client then 'compass_mcp_writer' else 'compass_mcp_reader' end);
  return jsonb_set(event, '{claims}', claims);
end;
$$;
