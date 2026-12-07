-- Fecha os privilégios das tabelas que só o servidor usa. A RLS já esconde as linhas (ligada, sem
-- política), mas no Supabase toda tabela nova nasce com privilégio total para anon e authenticated;
-- tirar o privilégio é a segunda camada (e vale mesmo se alguém criar uma política por engano).
-- schema_migrations não tinha RLS e era gravável por quem está logado.
alter table if exists schema_migrations enable row level security;

do $$
declare t text;
begin
  foreach t in array array['schema_migrations','pin_sessions','tg_updates','callback_tokens','import_files','panel_sessions',
                           'movimento_atendimentos','producer_erasures'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- tabelas futuras não nascem abertas para o papel público
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- hob_search_producers (0002) nasceu com EXECUTE para PUBLIC, o que inclui anon. A RLS barrava os dados,
-- mas a função não precisa ficar exposta. Refaz a regra de 0001 para tudo que existe hoje.
revoke execute on all functions in schema public from public, anon;
grant execute on function hob_role(), hob_norm(text), hob_like_escape(text),
  hob_search_producers(text,int,int), hob_search_support_points(text,int),
  hob_producers_near(float8,float8,int,int) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
