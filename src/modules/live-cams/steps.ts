/**
 * Los pasos del directo desde los móviles (diseños «Live cams» del lienzo de Enjoy, dic-2026) y cómo se parten en
 * diapositivas: lo que hace el público (invitación, consentimiento, la cola) y lo que pasa en la sala (realización, en
 * directo, después). Cada paso dice qué hace el asistente y qué significa para quien organiza («Para vosotros»).
 */
export const LIVE_CAM_KEYS = ['invite', 'consent', 'line', 'desk', 'live', 'after'] as const;
export type LiveCamKey = (typeof LIVE_CAM_KEYS)[number];
export interface LiveCamStep { key: LiveCamKey; label: string; says: string; owner?: string }
export interface LiveCamPart { n: number; of: number; title: string; keys: LiveCamKey[] }

export const LIVE_CAM_STEPS: LiveCamStep[] = [
  { key: 'invite', label: 'Escanea y entra', says: 'Suena la música y la pantalla invita: «Tu cámara en la pantalla grande». Escanea el QR, sin descargar nada, y pulsa «Ponme en pantalla».', owner: 'El mismo QR del evento: fotos, mensajes y canciones siguen ahí.' },
  { key: 'consent', label: 'Sabe lo que pasa', says: 'Tres líneas antes de encender la cámara: solo vídeo, sin sonido; no se graba; el equipo de realización elige quién sale. Pone su nombre y acepta.', owner: 'Consentimiento de imagen de cada persona, antes de salir.' },
  { key: 'line', label: 'En la cola', says: 'Se ve a sí mismo y su puesto («3.º en la cola»). Puede girar la cámara o salir cuando quiera.', owner: 'Hasta 20 móviles listos a la vez, esperando su turno.' },
  { key: 'desk', label: 'Vosotros elegís', says: 'En la ventana de realización: lo que está en pantalla y la cola de móviles en vivo, con su nombre y su señal. «Poner en pantalla», «Quitar», «+30 s».', owner: 'Nada sale sin que el operador lo elija: vuestro realizador o un técnico nuestro.' },
  { key: 'live', label: 'En la pantalla grande', says: 'De 1 a 4 móviles a la vez, en vertical y con su nombre. En el suyo ve «EN DIRECTO EN LA PANTALLA GRANDE» y cuánto lleva.', owner: 'Sale por HDMI o NDI: vuestra mesa lo mete como una fuente más.' },
  { key: 'after', label: 'Y la sala sigue', says: 'Al terminar: «Has salido en la pantalla grande» y le invitamos a mandar también una foto, que sale en pantalla y se queda en el álbum.', owner: 'Si la red falla, el móvil ofrece mandar una foto y la pantalla sigue con fotos y mensajes, sin que el público lo note.' },
];

const GROUPS: Array<{ title: string; keys: LiveCamKey[] }> = [
  { title: 'Lo que hace cada asistente', keys: ['invite', 'consent', 'line'] },
  { title: 'Y lo que pasa en la sala', keys: ['desk', 'live', 'after'] },
];
export const liveCamParts = (): LiveCamPart[] => GROUPS.map((g, i) => ({ n: i + 1, of: GROUPS.length, title: g.title, keys: g.keys }));
