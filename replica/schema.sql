-- ROTAS HOB · schema v1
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
as $$ select regexp_replace(lower(unaccent('unaccent'::regdictionary, coalesce(t, ''))), '\s+', ' ', 'g') $$;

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
                   check (role in ('admin','operador','consulta')),
  status           text not null default 'pendente'
                   check (status in ('pendente','ativo','revogado')),
  pin_hash         text,            -- argon2id; nunca o PIN em texto aberto
  pin_changed_at   timestamptz,
  approved_by      uuid references app_users(id) on delete set null,
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint tem_identidade check (telegram_id is not null or auth_user_id is not null)
);
create index on app_users (status, role);
create index on app_users (approved_by);

-- Sessão do PIN no bot: 30 min de inatividade, 5 erros bloqueiam por 15 min.
create table pin_sessions (
  user_id          uuid primary key references app_users(id) on delete cascade,
  expires_at       timestamptz,
  failed_attempts  int not null default 0 check (failed_attempts >= 0),
  locked_until     timestamptz,
  updated_at       timestamptz not null default now()
);

-- Idempotência do webhook: o Telegram reentrega. update_id repetido = ignora.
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

-- ---------------------------------------------------------------------------
-- Produtores
-- ---------------------------------------------------------------------------

create table producers (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique check (code ~ '^[0-9]+$'),   -- "1289420001"
  supplier_code         text,                                             -- "128942" (código curto)
  name                  text not null,
  address               text,
  city                  text,
  collection_kind       text check (collection_kind in
                          ('GRANEL','COOP. GRANEL INDIV.','AJUNTADOR','COLETIVO')),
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
  created_at   timestamptz not null default now(),
  unique (producer_id, lat, lon)
);
create index on producer_locations (producer_id);
create index on producer_locations (batch_id);
create index producer_locations_geom on producer_locations using gist (geom) where is_valid;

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
  search_text  text generated always as (hob_norm(coalesce(code,'') || ' ' || name)) stored,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (name, lat, lon)
);
create index support_points_busca_trgm on support_points using gin (search_text gin_trgm_ops);
create index on support_points (batch_id);
create index support_points_geom on support_points using gist (geom) where is_valid;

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
  created_at    timestamptz not null default now(),
  unique (route_id, kml_sha256)               -- reenviar o mesmo arquivo não duplica
);
create unique index route_versions_uma_vigente on route_versions (route_id) where is_current;
create index on route_versions (batch_id);
create index route_versions_track on route_versions using gist (track);

create table route_stops (
  id                uuid primary key default gen_random_uuid(),
  route_version_id  uuid not null references route_versions(id) on delete cascade,
  seq               int  not null check (seq > 0),
  kind              text not null check (kind in ('produtor','apoio')),
  producer_id       uuid references producers(id) on delete set null,
  support_point_id  uuid references support_points(id) on delete set null,
  name_raw          text not null,            -- "1290500001 - PABLO VINICIUS SOUSA RIBEIRO"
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

-- Busca por código (inteiro ou parcial), código curto ou nome sem acento.
create or replace function hob_search_producers(p_query text, p_limit int default 8, p_offset int default 0)
returns table (id uuid, code text, name text, score real)
language sql stable
set search_path = public, extensions
as $$
  with q as (select hob_norm(p_query) as n, regexp_replace(p_query, '\D', '', 'g') as digits)
  select p.id, p.code, p.name,
         case when p.code = q.digits or p.supplier_code = q.digits then 2.0::real
              else similarity(p.search_text, q.n) end as score
  from producers p, q
  where p.active and length(q.n) >= 2 and (
        (q.digits <> '' and (p.code like q.digits || '%' or p.supplier_code = q.digits))
     or p.search_text % q.n
     or p.search_text like '%' || q.n || '%')
  order by score desc, p.name
  limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
$$;

-- Produtores perto de um ponto (mensagem de localização do Telegram).
create or replace function hob_producers_near(p_lat float8, p_lon float8, p_radius_m int default 5000, p_limit int default 8)
returns table (producer_id uuid, code text, name text, distance_m float8)
language sql stable
set search_path = public, extensions
as $$
  select p.id, p.code, p.name,
         st_distance(l.geom, st_setsrid(st_makepoint(p_lon, p_lat), 4326)::geography) as distance_m
  from producer_locations l
  join producers p on p.id = l.producer_id and p.active
  where l.is_valid
    and st_dwithin(l.geom, st_setsrid(st_makepoint(p_lon, p_lat), 4326)::geography, least(p_radius_m, 50000))
  order by distance_m
  limit least(greatest(p_limit, 1), 50)
$$;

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
    'support_points','routes','route_versions','route_stops','search_log','audit_log','app_settings']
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
    execute format('create policy %I on %I for select to authenticated using (hob_role() is not null)',
                   t || '_leitura', t);
    execute format('create policy %I on %I for all to authenticated
                    using (hob_role() = ''admin'') with check (hob_role() = ''admin'')',
                   t || '_admin', t);
  end loop;
end $$;

-- Administração: só admin.
do $$
declare t text;
begin
  foreach t in array array['import_batches','import_issues','search_log','audit_log','app_settings']
  loop
    execute format('create policy %I on %I for all to authenticated
                    using (hob_role() = ''admin'') with check (hob_role() = ''admin'')',
                   t || '_admin', t);
  end loop;
end $$;

-- Usuários: cada um vê a própria linha; admin vê e altera todas.
create policy app_users_propria on app_users for select to authenticated
  using (auth_user_id = auth.uid());
create policy app_users_admin on app_users for all to authenticated
  using (hob_role() = 'admin') with check (hob_role() = 'admin');

-- pin_sessions, tg_updates e callback_tokens: RLS ligada e SEM policy = só a service role.

revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
