import { init as reveal } from '../deck/client';
import { onVisibility, prefersReducedMotion } from '../runtime';

/** Al verse: los paquetes se encienden uno a uno y el total sube. Tocar uno lo quita o lo pone (y el total se rehace). */
export function init(root: HTMLElement): () => void {
  const stopReveal = reveal(root);
  const packs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-pack]'));
  const totalBox = root.querySelector<HTMLElement>('.md-total');
  const totalEl = root.querySelector<HTMLElement>('[data-total]');
  const fmt = new Intl.NumberFormat(root.dataset.locale || 'es', { style: 'currency', currency: root.dataset.currency || 'EUR', maximumFractionDigits: 0 });
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let touched = false;
  const sum = () => packs.reduce((s, p) => s + (p.classList.contains('is-on') ? Number(p.dataset.price) || 0 : 0), 0);
  const paint = () => {
    if (totalEl) totalEl.textContent = fmt.format(sum());
    totalBox?.classList.remove('is-bump'); void totalBox?.offsetWidth; totalBox?.classList.add('is-bump');
  };
  const set = (p: HTMLButtonElement, on: boolean) => { p.classList.toggle('is-on', on); p.setAttribute('aria-pressed', String(on)); };
  if (prefersReducedMotion()) { packs.forEach((p) => set(p, true)); }
  else {
    packs.forEach((p) => set(p, false));
    if (totalEl) totalEl.textContent = fmt.format(0);
  }
  const stopVis = onVisibility(root, (v) => {
    if (!v || touched || prefersReducedMotion()) return;
    stopVis();
    packs.forEach((p, i) => timers.push(setTimeout(() => { if (!touched) { set(p, true); paint(); } }, 350 + i * 450)));
  }, 0.3);
  const handlers = packs.map((p) => {
    const h = () => {
      if (!touched) { touched = true; timers.splice(0).forEach(clearTimeout); packs.forEach((q) => { if (!q.classList.contains('is-on') && q !== p) set(q, true); }); }
      set(p, !p.classList.contains('is-on')); paint();
    };
    p.addEventListener('click', h); return () => p.removeEventListener('click', h);
  });
  return () => { timers.splice(0).forEach(clearTimeout); stopVis(); stopReveal(); handlers.forEach((h) => h()); };
}
