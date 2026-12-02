-- Decks (docs/DECKS.md): dos bloques animados más, como extras del catálogo en los espacios con la sección activada:
-- la receta del go-to-market (deck-flow: canales que llegan al centro, con su recorrido y su reparto) y el modelo por
-- paquetes (deck-model: se encienden uno a uno y el total se suma). Textos genéricos; no pisa nada.
do $$
declare
  t record;
  b record;
  m uuid;
begin
  for t in select x.tenant_id as id from public.tenant_feature x where x.decks loop
    for b in select * from (values
      ('deck-receta', 'deck-flow', 'Deck · La receta (go-to-market)', '{"eyebrow":"Go-to-market","title":"Cómo *llegamos* al mercado.","hub":{"label":"Tu empresa"},"lanes":[{"label":"Canal uno","who":"A quién llega","steps":["Primer paso","Segundo paso","Lo que deja"]},{"label":"Canal dos","who":"A quién llega"},{"label":"Canal tres","state":"next"}]}'::jsonb),
      ('deck-paquetes', 'deck-model', 'Deck · Modelo por paquetes', '{"eyebrow":"Modelo de negocio","title":"Cómo *ganamos dinero.*","packages":[{"name":"Paquete uno","price":0},{"name":"Paquete dos","price":0}],"unit":"al mes, por cliente"}'::jsonb)
    ) as x(key, block_type, name, props) loop
      m := null;
      insert into public.module (tenant_id, key, block_type, name, description, is_catalog)
      values (t.id, b.key, b.block_type, b.name, 'Bloque de deck de inversión: edítalo con lo vuestro.', true)
      on conflict (tenant_id, key) do nothing
      returning id into m;
      if m is not null then
        insert into public.module_version (tenant_id, module_id, version, default_props, status) values (t.id, m, 1, b.props, 'published');
      end if;
    end loop;
  end loop;
end $$;
