-- ROTAS HOB: schema completo para colar no SQL Editor do Supabase (Run).
-- Gerado por scripts/bundle-sql.mjs das migrações em db/migrations (0001_schema.sql a 0006_privilegios_servico.sql). Rode UMA vez, num projeto novo.
create table if not exists schema_migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());

-- ===== 0001_schema.sql =====
-- ROTAS HOB · schema v1.1
-- Postgres 15+ com PostGIS (Supabase). Rodar como primeira migration.
-- Regras de acesso: RLS no Supabase para o painel web; o bot do Telegram roda no
-- servidor com a service role e faz UMA checagem de autorização por consulta na
-- camada de dados (requireActiveUser) — a service role ignora RLS.

create schema if not exists extensions;
create extension if not exists postgis    with schema extensions;
create extension if not exists pg_trgm    with schema extensions;
create extension if not exists unaccent   with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Funções auxiliares
-- ---------------------------------------------------------------------------

-- Texto de busca: minúsculo, sem acento, espaços colapsados. IMMUTABLE para poder
-- ser usada em coluna gerada e em índice.
create or replace function hob_norm(t text) returns text
language sql immutable parallel safe
set search_path = extensions, public
as $$ select btrim(regexp_replace(lower(unaccent('unaccent'::regdictionary, coalesce(t, ''))), '\s+', ' ', 'g')) $$;

create or replace function hob_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Pessoas e acesso
-- ---------------------------------------------------------------------------

create table app_users (
  id               uuid primary key default gen_random_uuid(),
  auth_user_id     uuid unique references auth.users(id) on delete set null,  -- login do painel web
  telegram_id      bigint unique,                                             -- login do bot
  telegram_handle  text,
  display_name     text not null,
  role             text not null default 'consulta'
                   check (role in ('admin','consulta')),
  status           text not null default 'pendente'
                   check (status in ('pendente','ativo','revogado')),
  approved_by      uuid references app_users(id) on delete set null,
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint tem_identidade check (telegram_id is not null or auth_user_id is not null)
);
create index on app_users (status, role);
create index on app_users (approved_by);

-- PIN e sessão do PIN no bot: 30 min de inatividade, 5 erros bloqueiam por 15 min.
-- O hash mora AQUI (RLS sem policy = só o servidor) e não em app_users, que o próprio
-- usuário e o admin conseguem ler pela API. Hash = argon2id sobre HMAC(PIN, pepper do servidor).
create table pin_sessions (
  user_id          uuid primary key references app_users(id) on delete cascade,
  pin_hash         text,
  pin_changed_at   timestamptz,
  expires_at       timestamptz,
  failed_attempts  int not null default 0 check (failed_attempts >= 0),
  locked_until     timestamptz,
  updated_at       timestamptz not null default now()
);

-- Idempotência do webhook: o Telegram reentrega. Use hob_claim_update(): update já
-- concluído é ignorado; update que travou (done_at nulo há mais de 60 s) é reprocessado.
create table tg_updates (
  update_id    bigint primary key,
  received_at  timestamptz not null default now(),
  done_at      timestamptz
);
create index on tg_updates (received_at);   -- limpeza diária (> 7 dias)

-- callback_data do Telegram tem no máximo 64 bytes e qualquer um pode forjar um
-- botão. O botão carrega só um token curto; o estado fica aqui, preso ao usuário.
create table callback_tokens (
  token       text primary key check (length(token) between 8 and 24),
  user_id     uuid not null references app_users(id) on delete cascade,
  action      text not null,
  payload     jsonb not null default '{}',
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index on callback_tokens (user_id);
create index on callback_tokens (expires_at);

-- ---------------------------------------------------------------------------
-- Cadastros de apoio (vêm dos atributos dos KML)
-- ---------------------------------------------------------------------------

create table regions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- "116"
  name        text not null,                 -- "N. S. GLORIA"
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table subregions (
  id          uuid primary key default gen_random_uuid(),
  region_id   uuid references regions(id) on delete restrict,
  code        text not null unique,          -- "1161"
  name        text not null,                 -- "NSG"
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on subregions (region_id);

create table supervisors (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('campo','qualidade')),
  code        text not null,                 -- "0177" / "0178"
  login       text,                          -- "EBARRETO"
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (kind, code)
);

-- ---------------------------------------------------------------------------
-- Importação de KML/ZIP (o "gerenciador" do painel 1.2.0)
-- ---------------------------------------------------------------------------

create table import_batches (
  id                 uuid primary key default gen_random_uuid(),
  kind               text not null check (kind in ('produtores','rotas','misto')),
  status             text not null default 'enviado'
                     check (status in ('enviado','conferindo','conferido','aplicado','arquivado','falhou')),
  original_filename  text not null,
  storage_path       text not null,          -- ZIP/KML original intacto no Storage
  sha256             text not null,
  size_bytes         bigint not null check (size_bytes > 0),
  file_count         int,
  summary            jsonb not null default '{}',   -- contagens e avisos da conferência
  uploaded_by        uuid references app_users(id) on delete set null,
  applied_at         timestamptz,
  archived_at        timestamptz,
  storage_purged_at  timestamptz,            -- original apagado do Storage (retenção, LGPD)
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on import_batches (uploaded_by);
create index on import_batches (status, created_at desc);
create unique index on import_batches (sha256) where status in ('conferido','aplicado');

create table import_issues (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references import_batches(id) on delete cascade,
  severity    text not null check (severity in ('erro','aviso','info')),
  code        text not null,                 -- ex.: LAT_INVALIDA, CODIGO_DUPLICADO, XML_INVALIDO
  message     text not null,
  file_name   text,
  ref         text,                          -- código do produtor, rótulo da rota…
  created_at  timestamptz not null default now()
);
create index on import_issues (batch_id, severity);

-- O que o lote muda em relação ao que está vigente. É o que o admin vê antes de aplicar.
create table import_changes (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references import_batches(id) on delete cascade,
  entity      text not null check (entity in ('produtor','coordenada','rota','apoio')),
  ref         text not null,                 -- código do produtor, rótulo da rota…
  change      text not null check (change in ('novo','alterado','ausente_no_envio')),
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index on import_changes (batch_id, entity, change);

-- ---------------------------------------------------------------------------
-- Produtores
-- ---------------------------------------------------------------------------

create table producers (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique check (code ~ '^[0-9]+$'),   -- "1200000001"
  supplier_code         text,                                             -- "128942" (código curto)
  name                  text not null,
  address               text,
  city                  text,
  collection_kind       text,   -- GRANEL, COOP. GRANEL INDIV., AJUNTADOR, COLETIVO… valor novo = aviso, não erro
  region_id             uuid references regions(id) on delete set null,
  subregion_id          uuid references subregions(id) on delete set null,
  field_supervisor_id   uuid references supervisors(id) on delete set null,
  quality_supervisor_id uuid references supervisors(id) on delete set null,
  tank_capacity_l       numeric(10,1) check (tank_capacity_l >= 0),
  avg_volume_l          numeric(10,1) check (avg_volume_l >= 0),
  planned_volume_l      numeric(10,1) check (planned_volume_l >= 0),
  last_service_at       timestamptz,
  last_service_text     text,
  has_key               boolean,
  lgpd_form_answered    boolean,
  competitor_dairy      text,
  competitor_liters_day numeric(10,1),
  competitor_price_cents integer check (competitor_price_cents >= 0),     -- R$/L em centavos
  attrs                 jsonb not null default '{}',   -- o restante dos atributos do KML, como veio
  -- CPF do KML NÃO é importado (LGPD): o bot não precisa dele para buscar nem para rotear.
  data_as_of            timestamptz,                   -- data do arquivo-fonte (mostrada ao usuário)
  last_batch_id         uuid references import_batches(id) on delete set null,
  active                boolean not null default true,
  search_text           text generated always as
                          (hob_norm(code || ' ' || coalesce(supplier_code,'') || ' ' || name)) stored,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index producers_busca_trgm on producers using gin (search_text gin_trgm_ops);
create index on producers (supplier_code);
create index on producers (region_id);
create index on producers (subregion_id);
create index on producers (field_supervisor_id);
create index on producers (quality_supervisor_id);
create index on producers (last_batch_id);
create index on producers (collection_kind);

-- Retrato dos atributos do produtor por lote. Sem isso, arquivar/restaurar um envio
-- voltaria as rotas mas não os dados do produtor (hob_snapshot_producers grava, ao aplicar).
create table producer_versions (
  id           uuid primary key default gen_random_uuid(),
  producer_id  uuid not null references producers(id) on delete cascade,
  batch_id     uuid not null references import_batches(id) on delete cascade,
  data         jsonb not null,
  created_at   timestamptz not null default now(),
  unique (producer_id, batch_id)
);
create index on producer_versions (batch_id);

-- Apagado por pedido do titular (LGPD): o código fica numa lista de bloqueio para que o
-- próximo KML não traga o produtor de volta. O importador PULA estes códigos.
create table producer_erasures (
  code        text primary key,
  erased_by   uuid references app_users(id) on delete set null,
  erased_at   timestamptz not null default now()
);
create index on producer_erasures (erased_by);

-- Um produtor pode ter VÁRIAS coordenadas (o mesmo código aparece em lugares
-- diferentes nos KML). Todas ficam; nenhuma é "corrigida". Latitude fora de
-- -90..90 é gravada como veio, marcada inválida, e ignorada na busca e no mapa.
create table producer_locations (
  id           uuid primary key default gen_random_uuid(),
  producer_id  uuid not null references producers(id) on delete cascade,
  lat          numeric not null,
  lon          numeric not null,
  is_valid     boolean generated always as
                 (lat between -90 and 90 and lon between -180 and 180) stored,
  geom         geography(Point,4326) generated always as (
                 case when lat between -90 and 90 and lon between -180 and 180
                      then st_setsrid(st_makepoint(lon::float8, lat::float8), 4326)::geography end) stored,
  source       text not null check (source in ('produtor_kml','rota_kml')),
  batch_id     uuid references import_batches(id) on delete set null,
  active       boolean not null default true,   -- false quando o lote de origem é arquivado
  created_at   timestamptz not null default now(),
  unique (producer_id, lat, lon)
);
create index on producer_locations (producer_id);
create index on producer_locations (batch_id);
create index producer_locations_geom on producer_locations using gist (geom) where is_valid and active;

-- ---------------------------------------------------------------------------
-- Pontos de apoio (laticínio, lavador, balsa, garagem…)
-- ---------------------------------------------------------------------------

create table support_points (
  id           uuid primary key default gen_random_uuid(),
  code         text,                           -- "LAT-NSG", "NSG001-LVD"
  name         text not null,
  kind         text not null default 'apoio'
               check (kind in ('apoio','laticinio','lavador','balsa','garagem','outro')),
  lat          numeric not null,
  lon          numeric not null,
  is_valid     boolean generated always as
                 (lat between -90 and 90 and lon between -180 and 180) stored,
  geom         geography(Point,4326) generated always as (
                 case when lat between -90 and 90 and lon between -180 and 180
                      then st_setsrid(st_makepoint(lon::float8, lat::float8), 4326)::geography end) stored,
  attrs        jsonb not null default '{}',
  batch_id     uuid references import_batches(id) on delete set null,
  active       boolean not null default true,
  search_text  text generated always as (hob_norm(coalesce(code,'') || ' ' || name)) stored,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (name, lat, lon)
);
create index support_points_busca_trgm on support_points using gin (search_text gin_trgm_ops);
create index on support_points (batch_id);
create index support_points_geom on support_points using gist (geom) where is_valid and active;

-- ---------------------------------------------------------------------------
-- Rotas
-- ---------------------------------------------------------------------------

create table routes (
  id            uuid primary key default gen_random_uuid(),
  code          text not null check (code ~ '^[0-9]+$'),       -- "55001"
  suffix        text not null default '' check (suffix ~ '^[A-Z]?$'),   -- "D" | "R" | ""
  label         text generated always as
                  (code || case when suffix = '' then '' else ' ' || suffix end) stored,   -- "55001 D"
  subregion_id  uuid references subregions(id) on delete set null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (code, suffix)
);
create index on routes (subregion_id);

-- Cada importação gera uma versão; só uma é a vigente. Versões antigas ficam
-- (restauração e comparação), nada é apagado ao aplicar um envio.
create table route_versions (
  id            uuid primary key default gen_random_uuid(),
  route_id      uuid not null references routes(id) on delete cascade,
  batch_id      uuid not null references import_batches(id) on delete restrict,
  planned_at    timestamptz,                  -- "04/12/2026 16:42" (America/Sao_Paulo → UTC)
  ended_at      timestamptz,                  -- "Sem dt. fim" = null
  distance_km   numeric(8,1) check (distance_km >= 0),
  track         geography(LineString,4326),   -- "Trajeto Planejado"
  kml_xml       text not null,                -- KML da rota como veio, para o download fiel
  kml_sha256    text not null,
  is_current    boolean not null default false,
  needs_scrub   boolean not null default false,  -- um produtor deste KML foi apagado: o job reescreve kml_xml sem ele
  created_at    timestamptz not null default now(),
  unique (route_id, kml_sha256)               -- reenviar o mesmo arquivo não duplica
);
create unique index route_versions_uma_vigente on route_versions (route_id) where is_current;
create index on route_versions (batch_id);
create index on route_versions (needs_scrub) where needs_scrub;
create index route_versions_track on route_versions using gist (track);

create table route_stops (
  id                uuid primary key default gen_random_uuid(),
  route_version_id  uuid not null references route_versions(id) on delete cascade,
  seq               int  not null check (seq > 0),
  kind              text not null check (kind in ('produtor','apoio')),
  producer_id       uuid references producers(id) on delete set null,
  support_point_id  uuid references support_points(id) on delete set null,
  name_raw          text not null,            -- "1200000001 - NOME DO PRODUTOR"
  lat               numeric,
  lon               numeric,
  is_valid          boolean generated always as
                      (lat between -90 and 90 and lon between -180 and 180) stored,
  created_at        timestamptz not null default now(),
  unique (route_version_id, seq),
  constraint parada_coerente check (
    (kind = 'produtor' and support_point_id is null) or
    (kind = 'apoio'    and producer_id is null))
);
create index on route_stops (producer_id);
create index on route_stops (support_point_id);

-- ---------------------------------------------------------------------------
-- Uso, auditoria, configuração
-- ---------------------------------------------------------------------------

create table search_log (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references app_users(id) on delete set null,
  query         text not null,
  result_count  int not null default 0,
  channel       text not null default 'bot' check (channel in ('bot','painel')),
  created_at    timestamptz not null default now()
);
create index on search_log (user_id, created_at desc);
create index on search_log (created_at);        -- retenção: apagar > 90 dias

create table audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references app_users(id) on delete set null,
  action      text not null,                  -- 'usuario.autorizar', 'importacao.aplicar', 'pin.trocar'…
  entity      text,
  entity_id   text,
  meta        jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index on audit_log (actor_id, created_at desc);
create index on audit_log (entity, entity_id);

create table app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references app_users(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index on app_settings (updated_by);

insert into app_settings (key, value) values
  ('pin.inatividade_min', '30'),
  ('pin.erros_max',       '5'),
  ('pin.bloqueio_min',    '15'),
  ('busca.pagina',        '8'),
  ('dados.reindexar_min', '5');

-- ---------------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['app_users','pin_sessions','regions','subregions','supervisors',
    'import_batches','producers','support_points','routes','app_settings']
  loop
    execute format('create trigger %I before update on %I
                    for each row execute function hob_touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Consultas que o bot e o painel usam
-- ---------------------------------------------------------------------------

-- Torna uma versão a vigente da rota, de forma atômica.
create or replace function hob_set_current_route_version(p_version uuid) returns void
language plpgsql as $$
declare v_route uuid;
begin
  select route_id into v_route from route_versions where id = p_version for update;
  if v_route is null then raise exception 'versão de rota inexistente: %', p_version; end if;
  update route_versions set is_current = false where route_id = v_route and is_current and id <> p_version;
  update route_versions set is_current = true  where id = p_version;
end $$;

-- Em quais rotas vigentes o produtor está, e em que posição.
create view v_producer_routes with (security_invoker = true) as
select s.producer_id, r.id as route_id, r.label as route_label, rv.id as route_version_id, s.seq
from route_stops s
join route_versions rv on rv.id = s.route_version_id and rv.is_current
join routes r on r.id = rv.route_id
where s.producer_id is not null;

create or replace function hob_like_escape(t text) returns text
language sql immutable parallel safe
as $$ select replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') $$;

-- Busca por código (inteiro ou parcial), código curto ou nome sem acento.
-- Cada palavra digitada precisa aparecer (qualquer ordem); o operador % cobre erro de digitação.
-- Curingas digitados pelo usuário (% e _) são escapados.
-- Em ~700 produtores uma varredura é instantânea; se a base passar de ~50 mil, revisar o plano.
create or replace function hob_search_producers(p_query text, p_limit int default 8, p_offset int default 0)
returns table (id uuid, code text, name text, score real)
language sql stable
set search_path = public, extensions
as $$
  with q as (select hob_norm(p_query) as n, regexp_replace(coalesce(p_query,''), '\D', '', 'g') as digits)
  select p.id, p.code, p.name,
         case when p.code = q.digits or p.supplier_code = q.digits then 2.0::real
              else similarity(p.search_text, q.n) end as score
  from producers p, q
  where p.active and length(q.n) >= 2 and (
        (q.digits <> '' and (p.code like q.digits || '%' or p.supplier_code = q.digits))
     or not exists (select 1 from unnest(string_to_array(q.n, ' ')) tk
                    where tk <> '' and p.search_text not like '%' || hob_like_escape(tk) || '%')
     or p.search_text % q.n)
  order by score desc, p.name
  limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
$$;

create or replace function hob_search_support_points(p_query text, p_limit int default 8)
returns table (id uuid, code text, name text, kind text, score real)
language sql stable
set search_path = public, extensions
as $$
  with q as (select hob_norm(p_query) as n)
  select s.id, s.code, s.name, s.kind, similarity(s.search_text, q.n) as score
  from support_points s, q
  where s.active and s.is_valid and length(q.n) >= 2 and (
        not exists (select 1 from unnest(string_to_array(q.n, ' ')) tk
                    where tk <> '' and s.search_text not like '%' || hob_like_escape(tk) || '%')
     or s.search_text % q.n)
  order by score desc, s.name
  limit least(greatest(p_limit, 1), 50)
$$;

-- Produtores perto de um ponto (mensagem de localização do Telegram). Um produtor aparece
-- uma vez só, com a coordenada válida mais próxima.
create or replace function hob_producers_near(p_lat float8, p_lon float8, p_radius_m int default 5000, p_limit int default 8)
returns table (producer_id uuid, code text, name text, distance_m float8)
language sql stable
set search_path = public, extensions
as $$
  select p.id, p.code, p.name, d.dist
  from (
    select distinct on (l.producer_id) l.producer_id as pid,
           st_distance(l.geom, st_setsrid(st_makepoint(p_lon, p_lat), 4326)::geography) as dist
    from producer_locations l
    where l.is_valid and l.active
      and st_dwithin(l.geom, st_setsrid(st_makepoint(p_lon, p_lat), 4326)::geography, least(p_radius_m, 50000))
    order by l.producer_id, dist
  ) d
  join producers p on p.id = d.pid and p.active
  order by d.dist
  limit least(greatest(p_limit, 1), 50)
$$;

-- Webhook: true = este processo deve tratar o update; false = outro já tratou (ou está tratando).
create or replace function hob_claim_update(p_update_id bigint, p_stale_seconds int default 60) returns boolean
language plpgsql as $$
declare n int;
begin
  insert into tg_updates (update_id) values (p_update_id)
  on conflict (update_id) do update set received_at = now()
    where tg_updates.done_at is null
      and tg_updates.received_at < now() - make_interval(secs => p_stale_seconds);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Grava o retrato dos produtores tocados por um lote (chamar logo após aplicar).
create or replace function hob_snapshot_producers(p_batch uuid) returns int
language plpgsql as $$
declare n int;
begin
  insert into producer_versions (producer_id, batch_id, data)
  select p.id, p_batch, to_jsonb(p) - 'id' - 'search_text' - 'created_at' - 'updated_at'
  from producers p where p.last_batch_id = p_batch
  on conflict (producer_id, batch_id) do update set data = excluded.data;
  get diagnostics n = row_count;
  return n;
end $$;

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
    last_service_at = r.last_service_at, last_service_text = r.last_service_text, has_key = r.has_key,
    lgpd_form_answered = r.lgpd_form_answered, competitor_dairy = r.competitor_dairy,
    competitor_liters_day = r.competitor_liters_day, competitor_price_cents = r.competitor_price_cents,
    attrs = r.attrs, data_as_of = r.data_as_of, last_batch_id = r.last_batch_id, active = true
  where id = p_producer;
end $$;

-- Arquiva um lote aplicado: cada rota volta à versão anterior (de lote ainda aplicado), cada
-- produtor volta ao retrato anterior (ou fica inativo se o lote o criou), coordenadas do lote
-- deixam de valer. Nada é apagado: hob_restore_batch desfaz.
create or replace function hob_archive_batch(p_batch uuid, p_actor uuid default null) returns void
language plpgsql as $$
declare v_status text; rv record; pr record; v_prev uuid; v_data jsonb;
begin
  select status into v_status from import_batches where id = p_batch for update;
  if v_status is null then raise exception 'lote inexistente: %', p_batch; end if;
  if v_status <> 'aplicado' then
    raise exception 'só lote aplicado pode ser arquivado (status atual: %)', v_status;
  end if;

  for rv in select id, route_id, is_current from route_versions where batch_id = p_batch loop
    if rv.is_current then
      update route_versions set is_current = false where id = rv.id;
      v_prev := null;
      select v.id into v_prev
      from route_versions v join import_batches b on b.id = v.batch_id
      where v.route_id = rv.route_id and v.batch_id <> p_batch and b.status = 'aplicado'
      order by v.created_at desc limit 1;
      if v_prev is not null then perform hob_set_current_route_version(v_prev); end if;
    end if;
  end loop;

  for pr in select id from producers where last_batch_id = p_batch loop
    v_data := null;
    select v.data into v_data
    from producer_versions v join import_batches b on b.id = v.batch_id
    where v.producer_id = pr.id and v.batch_id <> p_batch and b.status = 'aplicado'
    order by v.created_at desc limit 1;
    if v_data is not null then perform hob_apply_producer_version(pr.id, v_data);
    else update producers set active = false where id = pr.id;
    end if;
  end loop;

  update producer_locations set active = false where batch_id = p_batch;
  update support_points     set active = false where batch_id = p_batch;
  update import_batches set status = 'arquivado', archived_at = now() where id = p_batch;
  insert into audit_log (actor_id, action, entity, entity_id)
  values (p_actor, 'importacao.arquivar', 'import_batches', p_batch::text);
end $$;

-- Restaura um lote arquivado: ele volta a ser a verdade (rotas, produtores, coordenadas).
create or replace function hob_restore_batch(p_batch uuid, p_actor uuid default null) returns void
language plpgsql as $$
declare v_status text; rv record; pv record;
begin
  select status into v_status from import_batches where id = p_batch for update;
  if v_status is null then raise exception 'lote inexistente: %', p_batch; end if;
  if v_status <> 'arquivado' then
    raise exception 'só lote arquivado pode ser restaurado (status atual: %)', v_status;
  end if;

  for rv in select id from route_versions where batch_id = p_batch loop
    perform hob_set_current_route_version(rv.id);
  end loop;
  for pv in select producer_id, data from producer_versions where batch_id = p_batch loop
    perform hob_apply_producer_version(pv.producer_id, pv.data);
  end loop;
  update producer_locations set active = true where batch_id = p_batch;
  update support_points     set active = true where batch_id = p_batch;
  update import_batches set status = 'aplicado', archived_at = null where id = p_batch;
  insert into audit_log (actor_id, action, entity, entity_id)
  values (p_actor, 'importacao.restaurar', 'import_batches', p_batch::text);
end $$;

-- Apaga um produtor a pedido do titular. Remove a linha (e, em cascata, coordenadas e
-- retratos), anonimiza as paradas, marca os KML de rota para reescrita e põe o código na
-- lista de bloqueio. O audit_log guarda só um hash curto do código, nunca nome ou código.
-- ATENÇÃO: os ZIPs originais no Storage também têm o dado; veja a retenção em architecture.md.
create or replace function hob_erase_producer(p_producer uuid, p_actor uuid default null) returns void
language plpgsql as $$
declare v_code text;
begin
  select code into v_code from producers where id = p_producer for update;
  if v_code is null then raise exception 'produtor inexistente: %', p_producer; end if;

  insert into producer_erasures (code, erased_by) values (v_code, p_actor) on conflict do nothing;
  update route_versions set needs_scrub = true
  where id in (select route_version_id from route_stops where producer_id = p_producer);
  update route_stops set name_raw = 'REMOVIDO', lat = null, lon = null where producer_id = p_producer;
  delete from producers where id = p_producer;
  insert into audit_log (actor_id, action, entity, entity_id)
  values (p_actor, 'produtor.apagar', 'producers', left(md5(v_code), 8));
end $$;

-- ---------------------------------------------------------------------------
-- Acesso: RLS (painel web). O bot usa a service role e checa em código.
-- ---------------------------------------------------------------------------

create or replace function hob_role() returns text
language sql stable security definer set search_path = public as $$
  select role from app_users where auth_user_id = auth.uid() and status = 'ativo'
$$;
revoke all on function hob_role() from public;
grant execute on function hob_role() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['app_users','pin_sessions','tg_updates','callback_tokens','regions',
    'subregions','supervisors','import_batches','import_issues','producers','producer_locations',
    'support_points','routes','route_versions','route_stops','search_log','audit_log','app_settings',
    'import_changes','producer_versions','producer_erasures']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Dados de consulta: qualquer usuário ativo lê; só admin escreve.
do $$
declare t text;
begin
  foreach t in array array['regions','subregions','supervisors','producers','producer_locations',
    'support_points','routes','route_versions','route_stops']
  loop
    execute format('create policy %I on %I for select to authenticated using ((select hob_role()) is not null)',
                   t || '_leitura', t);
    execute format('create policy %I on %I for all to authenticated
                    using ((select hob_role()) = ''admin'') with check ((select hob_role()) = ''admin'')',
                   t || '_admin', t);
  end loop;
end $$;

-- Administração: só admin.
do $$
declare t text;
begin
  foreach t in array array['import_batches','import_issues','import_changes','producer_versions',
    'producer_erasures','search_log','audit_log','app_settings']
  loop
    execute format('create policy %I on %I for all to authenticated
                    using ((select hob_role()) = ''admin'') with check ((select hob_role()) = ''admin'')',
                   t || '_admin', t);
  end loop;
end $$;

-- Usuários: cada um vê a própria linha; admin vê e altera todas.
create policy app_users_propria on app_users for select to authenticated
  using (auth_user_id = auth.uid());
create policy app_users_admin on app_users for all to authenticated
  using ((select hob_role()) = 'admin') with check ((select hob_role()) = 'admin');

-- pin_sessions, tg_updates e callback_tokens: RLS ligada e SEM policy = só a service role.

revoke all on all tables in schema public from anon;

-- Funções: PUBLIC recebe EXECUTE por padrão e revogar só de anon não fecha isso.
-- As de leitura vão para usuários logados (e continuam sob RLS); as que alteram dados
-- (arquivar, restaurar, apagar, snapshot, claim) só para a service role.
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant execute on function hob_role(), hob_norm(text), hob_like_escape(text),
  hob_search_producers(text,int,int), hob_search_support_points(text,int),
  hob_producers_near(float8,float8,int,int) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;

insert into schema_migrations (name, sha256) values ('0001_schema.sql', '0af081ded716c69c50f675f8b444d326b52aee16a1a09b0707e98d9511bc87f0');

-- ===== 0002_backend.sql =====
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

insert into schema_migrations (name, sha256) values ('0002_backend.sql', 'fc4d0a8ef1a0b9232451e1892caba9a694175090987ab039474a5cec10da5b41');

-- ===== 0003_import_flow.sql =====
-- ROTAS HOB · migração 0003 (fluxo de importação do painel: enviar → conferir → aplicar)
-- O envio fica guardado entre "conferido" e "aplicado". Depois de aplicar (ou descartar) o conteúdo
-- é apagado: o KML de cada rota já fica em route_versions.kml_xml, então nada do que o sistema usa
-- depende do arquivo original, e menos dado pessoal fica parado no banco.
-- Quando o Supabase Storage estiver configurado, o conteúdo pode migrar para o bucket privado;
-- só src/lib/import/batches.ts conhece esta tabela.

create table import_files (
  batch_id    uuid primary key references import_batches(id) on delete cascade,
  content     bytea not null check (octet_length(content) > 0),
  created_at  timestamptz not null default now()
);
alter table import_files enable row level security;   -- sem policy: só o servidor
revoke all on import_files from anon, authenticated;

insert into schema_migrations (name, sha256) values ('0003_import_flow.sql', 'ee3e2e74aae1fe9a3ba2b2da73a7e6cf28c88c2318666655c1b6203447c6f6c5');

-- ===== 0004_producer_active.sql =====
-- ROTAS HOB · migração 0004 (produtor ativo vem do arquivo)
-- O CSV de produtores marca quem parou de fornecer (coluna "Ativo" em branco). Esses produtores
-- ficam fora da busca, mas continuam guardados. Antes, restaurar/arquivar um lote reativava todo
-- mundo (active = true fixo); agora a versão guardada manda. Versões antigas, sem o campo, valem ativo.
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
    attrs = r.attrs, data_as_of = r.data_as_of, last_batch_id = r.last_batch_id,
    active = coalesce((p_data ->> 'active')::boolean, true)
  where id = p_producer;
end $$;

-- Origem da coordenada: o CSV do cadastro (SAP) também traz latitude e longitude.
alter table producer_locations drop constraint producer_locations_source_check;
alter table producer_locations add constraint producer_locations_source_check
  check (source in ('produtor_kml','produtor_csv','rota_kml'));

insert into schema_migrations (name, sha256) values ('0004_producer_active.sql', '5088b35d8faebcfbc7bc0aa3211563d642fc9330c713801ec9b5a7876cbe75e2');

-- ===== 0005_movimento.sql =====
-- ROTAS HOB · migração 0005 (movimento: Base de Dados do SmartQuestion)
-- Atendimentos (coleta, pré coleta, não coleta) de um período, com litros e motivo, vindos da planilha
-- "Coleta / NaoColeta / PreColeta - Base de Dados". Chave = número do atendimento: enviar o mesmo período
-- de novo atualiza em vez de duplicar. Guardamos só o que o painel usa; observações livres e nome do
-- motorista não entram. Retenção: 120 dias (limpeza diária). Apagar o produtor apaga o movimento dele.

alter table import_batches drop constraint import_batches_kind_check;
alter table import_batches add constraint import_batches_kind_check
  check (kind in ('produtores','rotas','misto','movimento'));

create table movimento_atendimentos (
  id            text primary key check (id ~ '^[0-9]{6,15}$'),   -- N° Atendimento
  producer_code text not null check (producer_code ~ '^[0-9]{1,12}$'),   -- 10 dígitos; 3–4 dígitos = coleta agregada
  type          text not null check (type in ('coleta','pre coleta','nao coleta')),
  started_at    timestamp not null,                              -- horário da Bahia, como no arquivo
  ended_at      timestamp,
  route         text,
  center        text,
  liters        numeric(10,1) check (liters >= 0),               -- só coleta; ausente nunca vira zero
  temperature   numeric(4,1),
  compartment   text,
  reason        text,                                            -- só PC e NC
  trip          text,
  carrier_code  text,
  alarm         text,
  x_exec        double precision,                                -- longitude onde a coleta foi feita
  y_exec        double precision,
  x_reg         double precision,                                -- ponto cadastrado
  y_reg         double precision,
  batch_id      uuid references import_batches(id) on delete set null,
  updated_at    timestamptz not null default now()
);
create index on movimento_atendimentos (producer_code, started_at desc);
create index on movimento_atendimentos (started_at);
create index on movimento_atendimentos (batch_id);
alter table movimento_atendimentos enable row level security;   -- sem policy: só o servidor

-- Apagar produtor a pedido do titular: leva junto o movimento dele (por código).
create or replace function hob_erase_producer(p_producer uuid, p_actor uuid default null) returns void
language plpgsql as $$
declare v_code text;
begin
  select code into v_code from producers where id = p_producer for update;
  if v_code is null then raise exception 'produtor inexistente: %', p_producer; end if;

  insert into producer_erasures (code, erased_by) values (v_code, p_actor) on conflict do nothing;
  update route_versions set needs_scrub = true
  where id in (select route_version_id from route_stops where producer_id = p_producer);
  update route_stops set name_raw = 'REMOVIDO', lat = null, lon = null where producer_id = p_producer;
  delete from movimento_atendimentos where producer_code = v_code;
  delete from producers where id = p_producer;
  insert into audit_log (actor_id, action, entity, entity_id)
  values (p_actor, 'produtor.apagar', 'producers', left(md5(v_code), 8));
end $$;

insert into schema_migrations (name, sha256) values ('0005_movimento.sql', '2883d86dd2c66c80ec16518571dfac690d25f3857c656999ae90b1dfd749cc1e');

-- ===== 0006_privilegios_servico.sql =====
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

insert into schema_migrations (name, sha256) values ('0006_privilegios_servico.sql', 'e0c32a4af35fa5836c580bfad6d3df7e6cf16b5ca2ea85b8e01f638869925940');
