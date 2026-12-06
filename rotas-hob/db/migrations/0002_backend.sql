-- ROTAS HOB · migração 0002 (backend)
-- 1) o estado do PIN do bot precisa de dois campos que o 0001 não previa;
-- 2) a ficha guarda tipo e litros do último atendimento como campos (e não dentro de attrs);
-- 3) a busca passa a devolver o total (uma consulta só, o bot mostra "8 de 23");
-- 4) o painel entra pelo Telegram (/painel gera um link de uso único), então há sessões do painel.

alter table pin_sessions
  add column if not exists pending_hash text,   -- criação do PIN: hash do PIN digitado, à espera da confirmação
  add column if not exists resume_query text;   -- busca feita com a sessão vencida, retomada depois do PIN

alter table producers
  add column if not exists last_service_kind   text,
  add column if not exists last_service_liters numeric(10,1) check (last_service_liters >= 0);

create or replace function hob_apply_producer_version(p_producer uuid, p_data jsonb) returns void
language plpgsql as $$
declare r producers;
begin
  r := jsonb_populate_record(null::producers, p_data);
  update producers set
    name = r.name, supplier_code = r.supplier_code, address = r.address, city = r.city,
    collection_kind = r.collection_kind, region_id = r.region_id, subregion_id = r.subregion_id,
    field_supervisor_id = r.field_supervisor_id, quality_supervisor_id = r.quality_supervisor_id,
    tank_capacity_l = r.tank_capacity_l, avg_volume_l = r.avg_volume_l, planned_volume_l = r.planned_volume_l,
    last_service_at = r.last_service_at, last_service_text = r.last_service_text,
    last_service_kind = r.last_service_kind, last_service_liters = r.last_service_liters,
    has_key = r.has_key,
    lgpd_form_answered = r.lgpd_form_answered, competitor_dairy = r.competitor_dairy,
    competitor_liters_day = r.competitor_liters_day, competitor_price_cents = r.competitor_price_cents,
    attrs = r.attrs, data_as_of = r.data_as_of, last_batch_id = r.last_batch_id, active = true
  where id = p_producer;
end $$;

-- Mesma regra da busca do 0001, agora com o total de resultados (count(*) over ()).
drop function if exists hob_search_producers(text, int, int);
create function hob_search_producers(p_query text, p_limit int default 8, p_offset int default 0)
returns table (id uuid, code text, name text, score real, total bigint)
language sql stable
set search_path = public, extensions
as $$
  with q as (select hob_norm(p_query) as n, regexp_replace(coalesce(p_query,''), '\D', '', 'g') as digits),
  hits as (
    select p.id, p.code, p.name,
           case when p.code = q.digits or p.supplier_code = q.digits then 2.0::real
                else similarity(p.search_text, q.n) end as score
    from producers p, q
    where p.active and length(q.n) >= 2 and (
          (q.digits <> '' and (p.code like q.digits || '%' or p.supplier_code = q.digits))
       or not exists (select 1 from unnest(string_to_array(q.n, ' ')) tk
                      where tk <> '' and p.search_text not like '%' || hob_like_escape(tk) || '%')
       or p.search_text % q.n)
  )
  select id, code, name, score, count(*) over () as total
  from hits
  order by score desc, name
  limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
$$;
grant execute on function hob_search_producers(text,int,int) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function hob_search_producers(text,int,int) to service_role;
  end if;
end $$;

-- Sessão do painel. O cookie leva um token aleatório; aqui fica só o hash SHA-256 dele.
create table panel_sessions (
  token_hash    text primary key check (length(token_hash) = 64),
  user_id       uuid not null references app_users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null
);
create index on panel_sessions (user_id);
create index on panel_sessions (expires_at);
alter table panel_sessions enable row level security;   -- sem policy: só o servidor
revoke all on panel_sessions from anon, authenticated;
