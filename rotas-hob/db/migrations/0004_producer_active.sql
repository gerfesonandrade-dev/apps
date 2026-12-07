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
