-- Aprender de las conversaciones (docs/APRENDIZAJE.md): ¿se ha revisado? y cuántos fallos hay. Solo lectura y solo
-- cifras (nada de lo que dice nadie: eso se lee en Plataforma → Aprendizaje). Lo lanza «Producción» → aprendizaje.
--   psql "$SUPABASE_DB_URL" -f scripts/learning-report.sql
\set ON_ERROR_STOP on
\pset pager off
\pset footer off
begin read only;

\echo '== Revisiones hechas (las últimas 5)'
select created_at at time zone 'Europe/Madrid' as hecha, period_from at time zone 'Europe/Madrid' as desde,
       period_to at time zone 'Europe/Madrid' as hasta, conversations as conversaciones, messages as mensajes,
       jsonb_array_length(coalesce(report->'findings', '[]'::jsonb)) as problemas, model as modelo, left(error, 120) as error
from public.assistant_review order by created_at desc limit 5;

\echo '== Por día (hora de Madrid): personas · suyos · respuestas · errores · «Cambiar» · cancelados · audios no entendidos · MCP'
select (at at time zone 'Europe/Madrid')::date as dia,
       count(distinct user_id) as personas,
       count(*) filter (where dir = 'in') as suyos,
       count(*) filter (where dir = 'out') as respuestas,
       count(*) filter (where dir = 'error') as errores,
       count(*) filter (where dir = 'in' and ((step = 'confirm' and meta->>'after' = 'amend') or (kind = 'button' and text = 'change'))) as cambiar,
       count(*) filter (where dir = 'in' and step is distinct from 'idle' and meta->>'after' = 'idle' and text ~* '^\s*(cancela|olv[ií]dalo)') as cancelados,
       count(*) filter (where dir = 'in' and (meta->>'transcribed') = 'false') as audios_no_entendidos,
       count(*) filter (where dir = 'mcp') as mcp
from public.assistant_log group by 1 order by 1;

\echo '== Por espacio (desde el principio)'
select coalesce(t.slug, '(sin espacio)') as espacio, count(distinct l.user_id) as personas,
       count(*) filter (where l.dir = 'in') as suyos, count(*) filter (where l.dir = 'error') as errores,
       count(*) filter (where l.dir = 'mcp') as mcp
from public.assistant_log l left join public.tenant t on t.id = l.tenant_id group by 1 order by 3 desc;

\echo '== Errores por tipo y paso (sin el texto)'
select kind as tipo, coalesce(step, '-') as paso, count(*) as veces,
       max(at) at time zone 'Europe/Madrid' as el_ultimo
from public.assistant_log where dir = 'error' group by 1, 2 order by 3 desc limit 20;
\echo '== Errores agrupados por su causa (lo que falló por dentro; sin lo que pidió nadie)'
select l.kind as tipo, left(regexp_replace(coalesce(l.meta->>'cause', l.meta->>'result'), '[0-9a-f-]{36}', '<id>', 'g'), 120) as causa, count(*) as veces
from public.assistant_log l where l.dir = 'error' group by 1, 2 order by 3 desc limit 15;
rollback;
