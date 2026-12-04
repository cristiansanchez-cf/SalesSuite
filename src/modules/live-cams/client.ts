import { onVisibility, prefersReducedMotion } from '../runtime';

/**
 * Por instancia: los pasos del directo desde los móviles. Va solo mientras se ve; tocar un paso lo deja ahí.
 * El dedo pulsa «Ponme en pantalla» y «Encender cámara». «Vosotros elegís» va de corrido: en la pantalla hay todas las
 * cámaras menos una y el móvil espera («1.º»); entra un momento la ventana de realización, el dedo pulsa «Poner en
 * pantalla», la ventana se va y en la pantalla ya están todas, con su móvil en «EN DIRECTO» y el contador corriendo.
 * «En la pantalla grande» sigue desde ahí (sin volver a entrar las cámaras) si viene de ese paso.
 */
const DURATION: Record<string, number> = { invite: 3400, consent: 3600, line: 3000, desk: 6400, live: 4200, after: 3600 };
/** La ventana de realización: cuándo entra, cuándo pulsa el dedo y cuánto se queda tras elegir (ms desde el paso). */
const DESK = { open: 900, tap: 1700, close: 800 };

export function init(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>('.lc-stage');
  const btns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-step-btn]'));
  const finger = stage?.querySelector<HTMLElement>('[data-finger]') ?? null;
  const timer = stage?.querySelector<HTMLElement>('[data-timer]') ?? null;
  if (!stage || !btns.length) return () => {};
  const keys = btns.map((b) => b.dataset.stepBtn!);
  const n = Number(stage.dataset.n) || 3;
  const reduced = prefersReducedMotion();
  let auto = root.dataset.autoplay === '1' && !reduced;
  let visible = false;
  let idx = 0;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let tick: ReturnType<typeof setInterval> | undefined;
  let secs = 0;
  let prev = '';
  const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };
  const clear = () => { timers.splice(0).forEach(clearTimeout); if (tick) clearInterval(tick); tick = undefined; };

  function count(from: number) {
    if (!timer) return;
    secs = from;
    timer.textContent = `0:${String(secs).padStart(2, '0')}`;
    if (reduced) return;
    if (tick) clearInterval(tick);
    tick = setInterval(() => { secs = Math.min(59, secs + 1); timer.textContent = `0:${String(secs).padStart(2, '0')}`; }, 1000);
  }

  function cams(k: number) { for (let i = 0; i < 4; i++) stage!.classList.toggle(`is-cam-${i}`, i < k); }

  function tap(target: HTMLElement | null, at: number, then?: () => void) {
    if (!target) return;
    if (!finger || reduced) { if (then) later(at, then); return; }
    later(at, () => {
      const p = stage!.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      const s = finger.offsetWidth / 2;
      finger.style.left = `${r.left - p.left + r.width / 2 - s}px`;
      finger.style.top = `${r.top - p.top + r.height / 2 - s}px`;
      finger.style.opacity = '1';
    });
    later(at + 550, () => { finger.classList.remove('is-tap'); void finger.offsetWidth; finger.classList.add('is-tap'); then?.(); });
    later(at + 1100, () => { finger.style.opacity = '0'; });
  }

  function show(i: number) {
    clear();
    idx = (i + keys.length) % keys.length;
    const key = keys[idx]!;
    btns.forEach((b, j) => b.setAttribute('aria-selected', String(j === idx)));
    stage!.dataset.step = key;
    const from = prev;
    prev = key;
    stage!.classList.remove('is-picked', 'is-desk');
    if (finger) finger.style.opacity = '0';
    if (timer) timer.textContent = '0:00';
    const dur = DURATION[key] ?? 3600;
    if (key === 'desk') {
      // En pantalla, todas menos la suya; la ventana entra, el operador la elige, la ventana se va y ya están todas.
      cams(n - 1);
      const pick = () => { stage!.classList.add('is-picked'); cams(n); count(0); };
      if (reduced) { stage!.classList.add('is-desk'); pick(); }
      else {
        later(DESK.open, () => stage!.classList.add('is-desk'));
        tap(stage!.querySelector<HTMLElement>('.lc-put[data-tap]'), DESK.tap, () => { pick(); later(DESK.close, () => stage!.classList.remove('is-desk')); });
      }
    } else if (key === 'live') {
      if (from === 'desk' && auto) { cams(n); count(secs); }
      else {
        cams(0);
        for (let c = 0; c < n; c++) later(reduced ? 0 : 150 + c * 350, () => cams(c + 1));
        count(reduced ? 12 : 0);
      }
    } else {
      cams(n);
      const ph = stage!.querySelector<HTMLElement>(`.lc-ph--${key === 'invite' ? 'home' : key}`);
      tap(ph?.querySelector<HTMLElement>('[data-tap]') ?? null, dur - 1500);
    }
    btns[idx]!.style.setProperty('--dur', `${dur}ms`);
    root.classList.toggle('is-auto', auto && visible);
    if (auto && visible) later(dur, () => show(idx + 1));
  }

  btns.forEach((b, i) => b.addEventListener('click', () => { auto = false; root.classList.remove('is-auto'); show(i); }));
  const stopVis = onVisibility(root, (v) => { visible = v; if (v) show(auto ? 0 : idx); else clear(); });
  show(0);
  return () => { clear(); stopVis(); };
}
