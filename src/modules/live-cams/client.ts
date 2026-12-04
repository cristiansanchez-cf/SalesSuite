import { onVisibility, prefersReducedMotion } from '../runtime';

/**
 * Por instancia: los pasos del directo desde los móviles. Va solo mientras se ve; tocar un paso lo deja ahí.
 * El dedo pulsa «Ponme en pantalla» y «Encender cámara»; en la ventana de realización pulsa «Poner en pantalla» y
 * entra la última cámara; en directo, el contador del móvil corre.
 */
const DURATION: Record<string, number> = { invite: 3400, consent: 3600, line: 3000, desk: 4400, live: 4200, after: 3600 };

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
  const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };
  const clear = () => { timers.splice(0).forEach(clearTimeout); if (tick) clearInterval(tick); tick = undefined; };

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
    stage!.classList.remove('is-picked');
    if (finger) finger.style.opacity = '0';
    if (timer) timer.textContent = '0:00';
    const dur = DURATION[key] ?? 3600;
    if (key === 'desk') {
      // Están en pantalla todas menos la última; el operador elige y entra.
      cams(n - 1);
      tap(stage!.querySelector<HTMLElement>('.lc-put[data-tap]'), reduced ? 0 : 1600, () => { stage!.classList.add('is-picked'); cams(n); });
    } else if (key === 'live') {
      cams(0);
      for (let c = 0; c < n; c++) later(reduced ? 0 : 150 + c * 350, () => cams(c + 1));
      if (timer && !reduced) { let s = 0; tick = setInterval(() => { s++; timer.textContent = `0:${String(s).padStart(2, '0')}`; }, 1000); }
      else if (timer) timer.textContent = '0:12';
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
