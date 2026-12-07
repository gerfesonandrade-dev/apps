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
