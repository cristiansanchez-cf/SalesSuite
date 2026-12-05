# Personalizar la propuesta

En el editor, justo debajo de «Compartir»: **Personaliza para {cliente}**. Tres huecos:

| Hueco | Qué subir | Dónde sale |
|---|---|---|
| Logo | Su logo (PNG, JPG, WebP o SVG, hasta 5 MB) | Arriba a la izquierda de la pantalla en vivo, en lugar de su nombre |
| Fotos | Hasta 8: de su local, de su Instagram (PNG, JPG o WebP, hasta 8 MB) | En «Foto» (su foto a pantalla completa) y dentro del móvil que la envía |
| Vídeos | Hasta 4 (MP4 o WebM, hasta 30 MB cada uno) | El primero, en la pantalla de sus visuales (o el reclamo): el móvil lo sube y el vídeo sale de fondo con el QR pequeño encima. Todos, en las cámaras del directo desde los móviles (`live-cams`): el primero es el del asistente que el realizador pone en pantalla; los demás, las cámaras que ya están en directo |

Idea de venta: con su logo, un generador de vídeo (Gemini, Runway…) hace en 5 minutos un visual suyo. Lo subes y la propuesta enseña **su** local funcionando.

## Cómo funciona

- La subida va **directa del navegador a Storage** con una URL firmada (un vídeo no cabe en una petición de Vercel): `POST /admin/api/dossiers/:id/media {step:'sign'}` → `PUT` del archivo → `POST {step:'attach', url}`. Quitar: `DELETE {url}`.
- Permisos (migración `20261024000000_client_media.sql`): solo el autor de la propuesta, un admin o el jefe/a de ventas, y solo en `<espacio>/dossiers/<propuesta>/…` (`can_edit_dossier_media`). Test: `supabase/tests/42_client_media.test.sql`.
- Se guarda en `dossier.client_media` (`{logo, photos[], video, videos[]}`: `video` es siempre el primero; quitarlo sube el siguiente). Los vídeos se ordenan con las flechas de cada miniatura (`POST {step:'order', kind:'video', urls}`, que tiene que traer exactamente los mismos). En «Pantallas», la del reclamo o la de sus visuales deja elegir **qué vídeo** sale (`scenes[].src`); sin elegir, el principal, la propuesta pública lo devuelve (`media`) y llega a los módulos en `ctx.media`. Lo usan la pantalla en vivo y el directo desde los móviles (`live-cams`: sus fotos en las cámaras si el bloque no trae fotos propias, sus vídeos sin sonido en las cámaras y su logo arriba en la pantalla); cualquier módulo puede.
- En demo no hay Storage: los archivos van a memoria (`/demo-media/…`) y se pierden al reiniciar.

## Su web (captura de su página)

Para los módulos que enseñan la web del cliente (hoy `site-verify`, el sello de SciScreen encima de su página), en
**Personalizar** sale **Su web**: la dirección viene de la ficha del CRM (se puede cambiar) y **Hacer captura** trae su
página de inicio como se ve en un portátil (1440×900). Se sube a la carpeta de la propuesta y queda como `site` (con la
dirección en `siteUrl`, que va en la barra del navegador). Si la web no se deja (bloquea robots, tarda demasiado, o se han
hecho muchas hoy), lo dice y se puede **subir la captura a mano** (PNG, JPG o WebP, hasta 8 MB).

- **Quién la hace:** un navegador externo, Microlink (`src/lib/site-shot/`). Sin clave, unas 50 capturas al día; con
  `MICROLINK_API_KEY` (Vercel), las del plan. Solo recibe la dirección pública de la web. `SITE_SHOT=off` la apaga (queda
  subirla a mano). El servidor solo descarga la imagen de su CDN (`*.microlink.io`), con tope de 8 MB.
- **Demo:** sin red, una web de ejemplo (`public/demo/web-ejemplo.jpg`, la de una marca inventada).
- **Pruebas:** `src/lib/site-shot/site-shot.test.ts` y `scripts/smoke-site.cjs`.

## Traer de sus redes (Instagram y TikTok)

Si la empresa vinculada a la propuesta tiene su Instagram o su TikTok en el CRM, en **Fotos** y **Vídeo** sale «De su
Instagram» / «De su TikTok». Pensado para el móvil: se abre a pantalla completa con sus 12 últimas publicaciones
(miniaturas), con lo propuesto ya marcado; se toca para marcar o desmarcar y **Añadir a la propuesta**. Cada una se
descarga, se sube a la carpeta de la propuesta y queda como foto o vídeo, igual que una subida a mano.

- **Mientras trae:** barra de progreso; «Seguir en segundo plano» cierra la ventana y la tarjeta enseña la barra y,
  al acabar, el resumen (lo añadido y lo que falló). Salir de la página mientras trae lo pregunta el navegador.
- **Cargar más** (Instagram y TikTok): debajo de las publicaciones, la página siguiente (12 más, `cursor` de
  `media-list`), una petición cada vez. Se añaden a la misma caché de una hora (hasta 120 por perfil; migración
  `20261229000000_social_pages.sql`), así que las posiciones no cambian. La última página llena trae cursor y la
  siguiente sale vacía: ahí desaparece el botón. Un cursor que ya no vale (`INVALID_CURSOR`) no se reintenta: la lista
  queda caducada y, al volver a abrirla, se pide la primera página.
- **Instagram va por la API oficial de Meta** (desde noviembre de 2026): las cuentas de empresa o creador (casi todas
  las marcas) paginan entero. Las **personales** dan como mucho la primera página: si al pedir más llega
  `LOGIN_REQUIRED`, se queda con lo que hay («Es una cuenta personal…»); si llega ya en la primera, se sigue sin
  Instagram (pegar el enlace o subir las fotos a mano) y no se vuelve a pedir en la hora. TikTok pagina hasta unas 600.
- **La red limitando** (`503 UPSTREAM_UNAVAILABLE`, `429 RATE_LIMITED`): si `Retry-After` es de 20 s o menos, el
  servidor espera y reintenta una vez; si pide más, el editor espera lo que diga (como mucho 2 minutos) y lo reintenta
  una sola vez, al abrir la lista y en «Cargar más»; si sigue, se sigue sin esa red. Nunca en bucle: un dossier sin
  Instagram o sin TikTok es mejor que bloquear la herramienta para todos. `500`: no se reintenta solo (la API pide
  esperar unos minutos). 401/403 por la clave: no se reintenta y se avisa (en el registro y en el editor). Al traer
  varias, una publicación restringida (`LOGIN_REQUIRED`) o no disponible se salta y se sigue con las demás.
- **Las que no salen**: «Pega el enlace de la publicación» (Instagram `/p/`, `/reel/`, `/tv/`; TikTok
  `/@usuario/video|photo/…` o `vm.tiktok.com`). Si es un vídeo y aún no hay, va como vídeo; si no, su foto.
- **Qué se propone:** tantas fotos como huecos queden (hasta 4) y un vídeo si no hay. Primero las fijadas, luego por
  engagement (likes + comentarios; reproducciones en vídeo), a igualdad la más reciente. De un carrusel, la primera foto.
- **API de medios** (InternalApps, `docs/API.md` de ese repo): `POST /api/media-list` y `POST /api/media-download` con
  `X-API-Key: CONVERT_API_KEY` (Vercel; `MEDIA_API_URL` si cambia la dirección). Código: `src/lib/social/`.
- **Sus reglas:** una petición cada vez, esperando la respuesta (el editor las manda de una en una y el servidor las
  pone en fila; ya no hace falta esperar entre descargas ni entre perfiles); un perfil no se vuelve a listar en una hora (`social_profile_cache`, migración
  `20261223000000_social_media_cache.sql`); solo se descarga lo elegido. Los enlaces de descarga caducan en 1 hora: se
  descargan en el momento y nunca van a la propuesta. El servidor solo descarga de `storage.googleapis.com`.
- **Miniaturas:** pasan por `GET /admin/api/dossiers/:id/social?key=&thumb=n` (Instagram no deja enseñarlas desde otra
  web), solo de las publicaciones listadas y de los servidores de imágenes de Instagram y TikTok.
- **Límites de la propuesta:** fotos hasta 8 MB (PNG, JPG o WebP) y 8 en total; vídeo hasta 30 MB (MP4 o WebM). Lo
  que no cabe se salta y se dice.
- **Fallos:** nunca bloquean la propuesta. Perfil privado o inexistente, publicación no disponible, red limitando
  («prueba en 5-10 minutos»), archivo grande o clave mal puesta: se explica y se sigue con el resto.
- Sin `CONVERT_API_KEY` no sale el botón (en demo, unas publicaciones de ejemplo). `/api/health` → `socialMediaConfigured`.
- Smoke: `scripts/smoke-social.cjs` (en móvil). Pruebas: `src/lib/social/media-api.test.ts`.

## Cómo se ve: presentación o hacia abajo

En la misma tarjeta, **Cómo se ve**: «Presentación» (por defecto) o «Hacia abajo». Se guarda en `client_media.layout` (`'slides' | 'scroll'`, sin migración: va dentro del jsonb).

- **Presentación** (`DossierView.astro`): una sección por pantalla, en horizontal, como pasar páginas. Flechas a los lados (abajo en el móvil), deslizar con el dedo (scroll-snap), teclado (← → / RePág AvPág), puntos y «3 / 8». La diapositiva actual entra con un pequeño zoom; `#4` en la URL guarda dónde estás. Lo que no cabe se baja dentro de la diapositiva.
- Un módulo puede partirse en varias diapositivas con `parts` en el registro. Hoy, el móvil del invitado: 1–3 «Escanea y entra», 4–6 «Y sale en pantalla», álbum y canciones (lo que el cliente no tenga, fuera). Cada trozo va solo con una barra que dice cuánto falta para el siguiente paso.
- El destinatario puede cambiarlo con «Ver hacia abajo» / «Ver como presentación» (`?ver=scroll|slides`).
- Analítica: el tiempo por sección sigue igual (`data-item-id` en cada diapositiva); «hasta dónde ha llegado» es la diapositiva más lejana vista.

## Pantallas de la propuesta

En el editor, dentro del módulo **Pantalla en vivo**, la tarjeta **Pantallas** dice cuáles salen. Con «Elegir pantallas» el comercial las monta para ESTA propuesta sin tocar JSON: el tipo, el nombre (a la izquierda), el texto que sale en la pantalla, lo que cuenta él (debajo del nombre) y, donde toca, las fotos (de las que ha subido arriba). Se guarda en las props de la propuesta (`scenes`); «Volver a las del catálogo» lo quita. Componente: `src/components/admin/LiveScenes.svelte`.

| Tipo | Escena | Qué enseña |
|---|---|---|
| Sus visuales (su vídeo) + QR pequeño | `tp.idle` | Su vídeo de fondo (o unos visuales de ejemplo si no lo ha subido) con el QR en una tarjeta pequeña, que asoma cada pocos minutos |
| Foto a pantalla completa (sobre sus visuales) | `tp.full` / `club.photo` | La foto que suben, entera; se puede fijar cuál |
| QR en grande (con su texto) | `club.idle` | El QR gigante; con texto, ese texto en grande en vez de los reclamos (dinámicas) |
| Anuncio del local (texto o foto) | `club.promo` | Lo que el local manda desde su móvil: solo texto, a pantalla completa de un color (amarillo por defecto; rosa, naranja, morado, blanco u oscuro), con la pastilla «LOCAL · ANUNCIO» y el texto como titular; con foto (su cartel), la foto entera y el texto debajo |
| Carrusel de fotos | `club.carousel` | Las fotos que el local elige (anuncios o gente), una tras otra cada 2,6 s, enteras, con el QR |

**«Añadir «Encontrar el amor»»** mete cuatro pantallas: QR en grande «¿Quién quiere encontrar el amor? ¡Sube tu foto!» → la foto elegida en grande → QR en grande «¿Te interesa? Sube tu foto con un «1!»» → los interesados en grande con su «1!». Los textos están en `messages/builder.ts` (`scenes.love`), en los cuatro idiomas.

**Su vídeo, en una sola pantalla** (criterio de Cristian): con su vídeo subido no sale una pantalla «Su vídeo» aparte. La primera pantalla de sus visuales (`tp.idle`) pasa a enseñarlo, con el móvil subiéndolo; si no hay ninguna, el reclamo (`club.idle`) se convierte en ella, con el texto de `videoScene.says` («Sus visuales de fondo y, encima, el QR en pequeño…»). Solo sin ninguna de las dos sale como pantalla extra. Las «Su vídeo» puestas a mano antes se respetan.

Una foto que se quita en Personaliza deja de salir en las pantallas que la usaban (vuelven a las del cliente). Smoke: `scripts/smoke-live-scenes.cjs` (la propuesta simplificada de una promotora).

## Mensajes de ejemplo de la pantalla

Catálogo → «Mensajes de ejemplo de la pantalla» (`/admin/catalog/pantalla`, solo admin y solo si el espacio tiene la
pantalla en vivo): los mensajes, pies de foto y dedicatorias de canciones que salen en las pantallas **sin texto propio**
de todas las propuestas, con quién los firma (hasta 8 por grupo). Se guardan en la marca del espacio
(`tenant.brand.screenExamples`) y se leen al pintar cada propuesta: cambian en todas, también en las ya enviadas (en un
minuto como mucho, por la caché del espacio). Un grupo vacío sigue con los del kit; «Volver a los de ejemplo» los quita.
El texto puesto a mano en una pantalla (Pantallas → «Texto en pantalla») siempre manda sobre estos ejemplos.

## Vídeo del local de ejemplo

Las pantallas «Encima de tus visuales» y «Foto en tarjeta» necesitan unos visuales de fondo. Si el comercial no ha subido el vídeo del cliente, sale uno de ejemplo (`venueVideo` en la pantalla en vivo: `img/live/venue.webm` y `.mp4`, luces de club generadas, sin derechos de terceros). El navegador elige el formato que reproduce.

## Contacto del comercial

Cada propuesta lleva como botón principal el contacto de **quien la hizo**, para que el cliente le escriba directamente. Se pone en el editor, en la tarjeta **«Tu contacto en esta propuesta»** (encima del constructor), y vale para todas las propuestas de esa persona **en ese espacio** (quien trabaja en dos espacios tiene un contacto en cada uno).

| Canal | Qué poner | El botón abre |
|---|---|---|
| WhatsApp | Número con prefijo (+34 600 000 000) | `wa.me/<número>` con el saludo de la propuesta |
| KakaoTalk | ID o enlace `open.kakao.com` / `pf.kakao.com` | Con enlace, el chat; con ID, se enseña el ID (KakaoTalk no tiene enlace a un ID personal) |
| LINE | ID o enlace `line.me` | `line.me/ti/p/~<id>` |
| Telegram | @usuario | `t.me/<usuario>` |
| Instagram | @usuario | `ig.me/m/<usuario>` (mensaje directo) |
| LinkedIn | Enlace de su perfil o usuario | Su perfil (`linkedin.com/in/<usuario>`); solo enlaces de linkedin.com (migración `20261225000000_contact_linkedin.sql`) |
| Teléfono | Número con prefijo | `tel:` |
| Email | Dirección | `mailto:` con el título de la propuesta |

- Se guarda en la membresía (`membership.contact_channel` / `contact_value`, migración `20261117000000_security_hardening.sql`; antes en `users`, y se copió a cada espacio). Cada uno pone el suyo con `set_my_contact(tenant, …)`. La propuesta pública lo lee con `get_public_contact(token, tenant)` (misma puerta que `get_public_dossier`; solo nombre, canal y valor).
- **Sin canal, o con canal y sin valor**: la propuesta enseña el contacto de la marca (`brand.contact`), como antes. La tarjeta lo avisa («Falta tu número o usuario»).
- Después del suyo, el pie enseña los de la marca. En propuestas en coreano no se ofrece el WhatsApp de la marca (allí no se usa).
- También está en **Tu cuenta** («Tu contacto en las propuestas»).
- Un admin que abre la propuesta de alguien de su equipo ve su contacto y puede ponerlo por él (RPC `set_member_contact`, solo en su espacio: el admin de otro espacio no puede cambiar lo que ven los clientes de este); un gerente o comercial, solo el suyo.
- `scripts/sample-dossiers.ts` deja puesto el canal de los comerciales (`contactChannel` de las propuestas `perRep`; en Oquea Corea, KakaoTalk) si no tenían ninguno, con el valor vacío para que cada uno lo complete.
