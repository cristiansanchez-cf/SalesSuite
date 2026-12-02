import { init as reveal } from '../deck/client';
import { onVisibility, prefersReducedMotion } from '../runtime';

/**
 * Al elegir un canal: su panel, sus pasos que se encienden uno detrás de otro y su reparto que se llena. Mientras se ve
 * y nadie ha tocado, pasa solo de un canal «ya» al siguiente (los de fase 2 se ven, pero no entran en el bucle).
 */
const STEP_MS = 650;

export function init(root: HTMLElement): () => void {
  const stopReveal = reveal(root);
  const lanes = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lane]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-panel]'));
  if (!lanes.length) return stopReveal;
  lanes.forEach((l, i) => l.style.setProperty('--n', String(i)));
  const reduced = prefersReducedMotion();
  const loop = lanes.map((l, i) => (l.classList.contains('fl-lane--next') ? -1 : i)).filter((i) => i >= 0);
  let auto = !reduced && loop.length > 1;
  let visible = false;
  let cur = 0;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };
  const clear = () => { timers.splice(0).forEach(clearTimeout); };

  function pick(i: number) {
    clear();
    cur = i;
    lanes.forEach((l, j) => l.setAttribute('aria-selected', String(j === i)));
    panels.forEach((p, j) => { p.hidden = j !== i; p.classList.remove('is-filled'); });
    const panel = panels[i];
    const steps = Array.from(panel?.querySelectorAll<HTMLElement>('.fl-steps li') ?? []);
    steps.forEach((s) => s.classList.toggle('is-on', reduced));
    if (reduced) { panel?.classList.add('is-filled'); return; }
    steps.forEach((s, k) => later(200 + k * STEP_MS, () => s.classList.add('is-on')));
    const filled = 200 + steps.length * STEP_MS;
    later(filled, () => panel?.classList.add('is-filled'));
    if (auto && visible) later(filled + 2600, () => { const at = loop.indexOf(cur); pick(loop[(at + 1) % loop.length] ?? 0); });
  }

  const handlers = lanes.map((l, i) => { const h = () => { auto = false; pick(i); }; l.addEventListener('click', h); return () => l.removeEventListener('click', h); });
  const stopVis = onVisibility(root, (v) => { visible = v; if (v) pick(cur); else clear(); });
  return () => { clear(); stopVis(); stopReveal(); handlers.forEach((h) => h()); };
}
