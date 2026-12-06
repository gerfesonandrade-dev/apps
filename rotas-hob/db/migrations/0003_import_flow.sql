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
