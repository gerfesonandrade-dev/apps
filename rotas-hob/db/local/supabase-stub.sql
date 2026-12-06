-- SÓ PARA TESTE LOCAL. No Supabase de verdade estes objetos já existem. Nunca aplique em produção.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

-- Privilégios padrão que o Supabase dá aos papéis da API em tudo que nasce no schema public.
-- É por isso que a RLS importa: sem ela, a chave "anon" (pública) leria as tabelas.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- No Supabase o schema "extensions" já existe e os papéis da API têm uso nele.
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
