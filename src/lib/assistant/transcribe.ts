/**
 * Audios del asistente (docs/ASSISTANT.md): Whisper de OpenAI (OPENAI_API_KEY). Los audios de WhatsApp son OGG/Opus,
 * que Whisper acepta tal cual. Sin clave, el asistente pide que se lo escriban.
 */
import { meterUnits } from '../usage/meter';
/** `prompt`: nombres que suelen salir (su empresa, su nombre, sus clientes), para que Whisper los escriba bien. */
export type Transcriber = (audio: { bytes: Uint8Array; type: string }, language?: string, prompt?: string) => Promise<string>;

export const WHISPER_MODEL = 'whisper-1';
/** `feature`: dónde se apunta el coste (los del asistente o los de los leads, docs/COSTES.md). */
export function whisper(apiKey: string, fetchImpl: typeof fetch = fetch, feature = 'assistant.audio', tenantId?: string | null): Transcriber {
  return async (audio, language, prompt) => {
    const ext = /mpeg|mp3/.test(audio.type) ? 'mp3' : /mp4|m4a|aac/.test(audio.type) ? 'm4a' : /wav/.test(audio.type) ? 'wav' : 'ogg';
    const form = new FormData();
    form.append('file', new Blob([audio.bytes as BlobPart], { type: audio.type.split(';')[0] || 'audio/ogg' }), `audio.${ext}`);
    form.append('model', WHISPER_MODEL);
    // Con la duración: Whisper se cobra por minuto de audio.
    form.append('response_format', 'verbose_json');
    if (language) form.append('language', language.slice(0, 2));
    // Whisper usa la pista para escribir bien los nombres (SciScreen, Mariategui…); como mucho ~224 tokens.
    if (prompt?.trim()) form.append('prompt', prompt.trim().slice(0, 800));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60_000);
    try {
      const r = await fetchImpl('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: ctl.signal });
      const body = (await r.json().catch(() => null)) as { text?: string; duration?: number; error?: { message?: string } } | null;
      if (!r.ok) throw new Error(`Whisper ${r.status}: ${body?.error?.message ?? ''}`.slice(0, 300));
      await meterUnits(feature, 'openai', Number(body?.duration) || 0, { model: WHISPER_MODEL, ...(tenantId !== undefined ? { tenantId } : {}) });
      return String(body?.text ?? '').trim();
    } finally { clearTimeout(timer); }
  };
}
/** Demo y pruebas: un texto fijo. */
export const fixtureTranscriber: Transcriber = async () => 'He estado en Club Sol con Marta, les interesa la pantalla para los viernes. Quedamos en llamarla el jueves.';
/** Demo y pruebas: lo que diría un lead en un audio. */
export const fixtureLeadTranscriber: Transcriber = async () => 'Hola, sí, me interesa para el local los viernes. ¿Me dices precio y si lo podemos probar unos días?';
