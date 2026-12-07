-- ROTAS HOB: conferência de RLS e privilégios para colar no SQL Editor do Supabase (Run).
-- Não grava nada: usa funções temporárias (pg_temp) e desfaz os dados de teste.
-- Resultado: uma tabela com ✓/✗ por verificação. Qualquer ✗ traz o nome da tabela ou função.
-- Mesmas verificações de scripts/rls-check.mjs (que roda direto pelo Node quando há conexão ao banco).

create or replace function pg_temp.hob_add(acc jsonb, nome text, ok boolean, detalhe text default '') returns jsonb
language sql as $$ select acc || jsonb_build_array(jsonb_build_object('ok', ok, 'nome', nome, 'detalhe', coalesce(detalhe, ''))) $$;

-- executa uma consulta que devolve um valor e diz "val:<valor>" ou "err:<sqlstate>"
create or replace function pg_temp.hob_try(q text) returns text language plpgsql as $$
declare r text;
begin
  execute q into r;
  return 'val:' || coalesce(r, '');
exception when others then
  return 'err:' || sqlstate;
end $$;

create or replace function pg_temp.hob_rls_check() returns table (resultado text, verificacao text, detalhe text)
language plpgsql as $$
declare
  v jsonb := '[]'::jsonb;
  x text; n int; lista text;
  A constant uuid := '00000000-0000-0000-0000-00000000f0a1';
  C constant uuid := '00000000-0000-0000-0000-00000000f0c1';
  D constant uuid := '00000000-0000-0000-0000-00000000f0d1';
  tab text;
begin
  -- ---- catálogo
  select count(*) into n from pg_roles where rolname in ('anon', 'authenticated', 'service_role');
  v := pg_temp.hob_add(v, 'papéis anon, authenticated e service_role existem (é um banco Supabase)', n = 3);

  begin
    execute 'select count(*) from public.schema_migrations' into n;
  exception when others then n := 0; end;
  v := pg_temp.hob_add(v, 'as migrações foram aplicadas (schema_migrations com 6 ou mais)', n >= 6, 'aplicadas: ' || n);

  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p');
  v := pg_temp.hob_add(v, 'há tabelas no schema public', n >= 20, n::text);

  select string_agg(c.relname, ', ') into lista from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  v := pg_temp.hob_add(v, 'todas as tabelas têm RLS ligada', lista is null, lista);

  select string_agg(c.relname, ', ') into lista from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind in ('r', 'p') and (
      has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
      or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'));
  v := pg_temp.hob_add(v, 'anon não tem privilégio de ler ou gravar em tabela nenhuma', lista is null, lista);

  select string_agg(c.relname, ', ') into lista from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r'
      and c.relname in ('schema_migrations', 'pin_sessions', 'tg_updates', 'callback_tokens', 'import_files', 'panel_sessions', 'movimento_atendimentos', 'producer_erasures')
      and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
        or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger'));
  v := pg_temp.hob_add(v, 'tabelas só do servidor (PIN, sessões, arquivos de envio, movimento…) sem privilégio para anon e authenticated', lista is null, lista);

  select string_agg(tablename || '.' || policyname, ', ') into lista from pg_policies
    where schemaname = 'public' and roles::text ~ '\y(anon|public)\y';
  v := pg_temp.hob_add(v, 'nenhuma política vale para anon nem para public', lista is null, lista);

  select string_agg(tablename || '.' || policyname, ', ') into lista from pg_policies
    where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and not ((cmd = 'INSERT' or coalesce(qual, '') ~ 'hob_role.*= ''admin''') and (cmd = 'DELETE' or coalesce(with_check, '') ~ 'hob_role.*= ''admin'''));
  v := pg_temp.hob_add(v, 'política de escrita só existe para administrador', lista is null, lista);

  select string_agg(p.proname, ', ') into lista from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prokind = 'f' and p.proname like 'hob\_%' and has_function_privilege('anon', p.oid, 'execute');
  v := pg_temp.hob_add(v, 'anon não executa nenhuma função hob_*', lista is null, lista);

  select string_agg(p.proname, ', ') into lista from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prokind = 'f' and p.proname like 'hob\_%' and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname not in ('hob_role', 'hob_norm', 'hob_like_escape', 'hob_search_producers', 'hob_search_support_points', 'hob_producers_near');
  v := pg_temp.hob_add(v, 'authenticated só executa as funções de leitura liberadas (nada de apagar, arquivar, claim)', lista is null, lista);

  -- ---- comportamento, como cada papel; os dados de teste são desfeitos no fim
  begin
    insert into auth.users (id, email) values (A, 'rls-a@teste.invalid'), (C, 'rls-c@teste.invalid'), (D, 'rls-d@teste.invalid');
    insert into public.app_users (auth_user_id, display_name, role, status) values
      (A, 'RLS Admin', 'admin', 'ativo'), (C, 'RLS Consulta', 'consulta', 'ativo'), (D, 'RLS Revogado', 'consulta', 'revogado');
    insert into public.producers (code, name) values ('1299990001', 'PRODUTOR RLS EXEMPLO');
    insert into public.movimento_atendimentos (id, producer_code, type, started_at) values ('999999999', '1299990001', 'coleta', now());

    -- anon
    set local role anon;
    x := pg_temp.hob_try('select count(*) from public.producers');
    reset role;
    v := pg_temp.hob_add(v, 'anon: não lê produtores', x <> 'val:1' and x <> 'val:2', x);
    set local role anon;
    x := pg_temp.hob_try('select count(*) from public.app_users');
    reset role;
    v := pg_temp.hob_add(v, 'anon: não lê usuários', x !~ '^val:[1-9]', x);
    set local role anon;
    x := pg_temp.hob_try('select count(*) from public.movimento_atendimentos') || ' / ' ||
         pg_temp.hob_try($q$with i as (insert into public.movimento_atendimentos (id, producer_code, type, started_at) values ('999999998', '1', 'coleta', now()) returning 1) select count(*) from i$q$);
    reset role;
    v := pg_temp.hob_add(v, 'anon: não lê nem grava o movimento', x !~ 'val:[1-9]', x);
    set local role anon;
    x := pg_temp.hob_try($q$select hob_search_producers('maria')::text$q$);
    reset role;
    v := pg_temp.hob_add(v, 'anon não executa a busca', x like 'err:%', x);

    -- consulta (authenticated, perfil consulta)
    perform set_config('request.jwt.claim.sub', C::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', C, 'role', 'authenticated')::text, true);
    set local role authenticated;
    x := pg_temp.hob_try($q$with u as (update public.producers set name = 'HACK' returning 1) select count(*) from u$q$) || ' / ' ||
         pg_temp.hob_try($q$with d as (delete from public.producers returning 1) select count(*) from d$q$) || ' / ' ||
         pg_temp.hob_try($q$with i as (insert into public.producers (code, name) values ('1288888888', 'X') returning 1) select count(*) from i$q$);
    reset role;
    v := pg_temp.hob_add(v, 'consulta: update, delete e insert em produtores não alteram nada', x !~ 'val:[1-9]', x);
    set local role authenticated;
    x := pg_temp.hob_try('select count(*) from public.movimento_atendimentos');
    reset role;
    v := pg_temp.hob_add(v, 'consulta: não enxerga o movimento (só a service role)', x !~ '^val:[1-9]', x);
    set local role authenticated;
    x := pg_temp.hob_try($q$select count(*) from public.app_users where display_name like 'RLS %'$q$);
    reset role;
    v := pg_temp.hob_add(v, 'consulta: só vê a própria linha em app_users', x in ('val:0', 'val:1') or x like 'err:%', x);
    set local role authenticated;
    x := pg_temp.hob_try($q$with u as (update public.app_users set role = 'admin' where display_name = 'RLS Consulta' returning 1) select count(*) from u$q$);
    reset role;
    v := pg_temp.hob_add(v, 'consulta: não vira admin sozinho', x !~ '^val:[1-9]', x);

    -- administrador
    perform set_config('request.jwt.claim.sub', A::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', A, 'role', 'authenticated')::text, true);
    set local role authenticated;
    x := pg_temp.hob_try($q$select count(*) from public.app_users where display_name like 'RLS %'$q$);
    reset role;
    v := pg_temp.hob_add(v, 'admin: vê todas as linhas de app_users (ou a API não está exposta a ele)', x in ('val:3') or x like 'err:%', x);
    foreach tab in array array['pin_sessions', 'panel_sessions', 'tg_updates', 'callback_tokens', 'import_files', 'schema_migrations'] loop
      set local role authenticated;
      x := pg_temp.hob_try('select count(*) from public.' || tab);
      reset role;
      v := pg_temp.hob_add(v, 'admin logado não enxerga ' || tab || ' pela API', x !~ '^val:[1-9]', x);
    end loop;
    set local role authenticated;
    x := pg_temp.hob_try($q$select hob_claim_update(1)::text$q$) || ' / ' ||
         pg_temp.hob_try($q$select hob_erase_producer('00000000-0000-0000-0000-000000000001'::uuid, null)::text$q$) || ' / ' ||
         pg_temp.hob_try($q$select hob_archive_batch('00000000-0000-0000-0000-000000000001'::uuid, null)::text$q$);
    reset role;
    v := pg_temp.hob_add(v, 'admin logado não executa funções que alteram dados', x !~ 'val:', x);

    -- revogado
    perform set_config('request.jwt.claim.sub', D::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', D, 'role', 'authenticated')::text, true);
    set local role authenticated;
    x := pg_temp.hob_try('select count(*) from public.producers');
    reset role;
    v := pg_temp.hob_add(v, 'revogado: não lê produtores', x !~ '^val:[1-9]', x);

    raise exception using errcode = 'HOB01', message = v::text;   -- desfaz os dados de teste
  exception when sqlstate 'HOB01' then
    v := sqlerrm::jsonb;
  end;

  return query
    select case when (e->>'ok')::boolean then '✓' else '✗ FALHOU' end, e->>'nome', e->>'detalhe'
    from jsonb_array_elements(v) with ordinality t(e, ord) order by ord;
  return query
    select '—', 'resumo', (select count(*) filter (where (e->>'ok')::boolean) || ' de ' || count(*) || ' verificações passaram' from jsonb_array_elements(v) e);
end $$;

select * from pg_temp.hob_rls_check();
