-- ¿Llega lo que el equipo escribe desde la app de WhatsApp Business (smb_message_echoes)? Solo lectura y solo números
-- y horas: nada de textos ni teléfonos. Lo lanza el workflow «Producción» → whatsapp-ecos (docs/LEADS.md §2g).
--   psql "$SUPABASE_DB_URL" -v slug=enjoy -f scripts/wa-echoes-report.sql
\set ON_ERROR_STOP on
\pset pager off
\pset footer off
begin read only;
select id as tid from public.tenant where slug = :'slug' \gset

\echo '== WhatsApp del espacio'
select (s.whatsapp_phone_id is not null) as numero_conectado, s.whatsapp_enabled as activado
from public.lead_settings s where s.tenant_id = :'tid';

\echo '== Últimos 10 días (hora de Madrid): suyos · tuyos desde la app (ecos) · automáticos'
select (e.at at time zone 'Europe/Madrid')::date as dia,
       count(*) filter (where e.kind = 'message_in') as suyos,
       count(*) filter (where e.kind = 'message_out' and (e.data->>'manual')::boolean is true) as tuyos_app,
       count(*) filter (where e.kind = 'message_out' and coalesce((e.data->>'manual')::boolean, false) is false and e.data->>'channel' = 'whatsapp') as automaticos
from public.lead_event e
where e.tenant_id = :'tid' and e.at > now() - interval '10 days' and e.kind in ('message_in', 'message_out')
group by 1 order by 1;

\echo '== Lo último que ha llegado'
select (select max(at) at time zone 'Europe/Madrid' from public.lead_event where tenant_id = :'tid' and kind = 'message_out' and (data->>'manual')::boolean is true) as ultimo_tuyo_desde_app,
       (select max(at) at time zone 'Europe/Madrid' from public.lead_event where tenant_id = :'tid' and kind = 'message_in') as ultimo_suyo,
       (select count(*) from public.lead_event where tenant_id = :'tid' and (data->>'audio')::boolean is true) as audios_transcritos;
rollback;
