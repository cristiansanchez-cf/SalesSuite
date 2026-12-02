import { onVisibility, prefersReducedMotion } from '../runtime';

/**
 * Por instancia: los pasos de la tarjeta de fidelidad. Va solo mientras se ve; tocar un paso lo deja ahí.
 * En «Conseguir mi tarjeta» el dedo toca el botón; en la barra, el QR se escanea y entra el sello (y su contador).
 */
const DURATION: Record<string, number> = { poster: 2200, landing: 3000, wallet: 2600, stamp: 3200, near: 3200, reward: 3000 };

export function init(root: HTMLElement): () => void {
  const phone = root.querySelector<HTMLElement>('.lp-phone');
  const btns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-step-btn]'));
  const finger = root.querySelector<HTMLElement>('[data-finger]');
  if (!phone || !btns.length) return () => {};
  const keys = btns.map((b) => b.dataset.stepBtn!);
  const reduced = prefersReducedMotion();
  let auto = root.dataset.autoplay === '1' && !reduced;
  let visible = false;
  let idx = 0;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };
  const clear = () => { timers.splice(0).forEach(clearTimeout); };

  function tap(target: HTMLElement | null, at: number) {
    if (!finger || !target || reduced) return;
    later(at, () => {
      const p = phone!.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      finger.style.left = `${r.left - p.left + r.width / 2 - 17}px`;
      finger.style.top = `${r.top - p.top + r.height / 2 - 17}px`;
      finger.style.opacity = '1';
    });
    later(at + 550, () => { finger.classList.remove('is-tap'); void finger.offsetWidth; finger.classList.add('is-tap'); });
    later(at + 1100, () => { finger.style.opacity = '0'; });
  }

  function show(i: number) {
    clear();
    idx = (i + keys.length) % keys.length;
    const key = keys[idx];
    btns.forEach((b, j) => b.setAttribute('aria-selected', String(j === idx)));
    const screens = Array.from(phone!.querySelectorAll<HTMLElement>('.lp-screen'));
    screens.forEach((s) => s.classList.toggle('is-on', s.dataset.step === key));
    const scr = screens.find((s) => s.dataset.step === key);
    if (finger) finger.style.opacity = '0';
    const dur = DURATION[key] ?? 2800;
    if (scr) {
      // El sello: vuelve a su estado de partida y entra tras el escaneo.
      scr.classList.remove('is-stamped');
      const count = scr.querySelector<HTMLElement>('[data-after]');
      if (count) { count.dataset.was ??= count.textContent ?? ''; count.textContent = count.dataset.was; }
      if (key === 'stamp') later(reduced ? 0 : 2000, () => { scr.classList.add('is-stamped'); if (count) count.textContent = count.dataset.after ?? ''; });
      tap(scr.querySelector<HTMLElement>('[data-tap]'), dur - 1400);
    }
    btns[idx].style.setProperty('--dur', `${dur}ms`);
    root.classList.toggle('is-auto', auto && visible);
    if (auto && visible) later(dur, () => show(idx + 1));
  }

  btns.forEach((b, i) => b.addEventListener('click', () => { auto = false; root.classList.remove('is-auto'); show(i); }));
  const stopVis = onVisibility(root, (v) => { visible = v; if (v) show(auto ? 0 : idx); else clear(); });
  show(0);
  return () => { clear(); stopVis(); };
}
