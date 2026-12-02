/**
 * Los pasos de la tarjeta de fidelidad y cómo se parten en diapositivas: «consigue su tarjeta» (cartel, tarjeta,
 * Wallet) y «vuelve» (sello, aviso, premio). Lo que dicen sale de los diseños del producto (no de promesas).
 */
export const LOYALTY_KEYS = ['poster', 'landing', 'wallet', 'stamp', 'near', 'reward'] as const;
export type LoyaltyKey = (typeof LOYALTY_KEYS)[number];
export interface LoyaltyStep { key: LoyaltyKey; label: string; says: string; owner?: string }
export interface LoyaltyPart { n: number; of: number; title: string; keys: LoyaltyKey[] }

export function loyaltySteps(stamps: number, reward: string): LoyaltyStep[] {
  const r = reward.toLowerCase();
  return [
    { key: 'poster', label: 'Escanea el cartel', says: 'Un cartel en la barra con su QR. Sin descargar ninguna app.', owner: 'Lo sacas de la app, en cuatro estilos y con el premio ya puesto.' },
    { key: 'landing', label: 'Su tarjeta, en 10 segundos', says: `Ve qué gana (${stamps} sellos = ${r}) y se la guarda con Apple o Google.`, owner: 'Cada tarjeta es un cliente con nombre: en Miembros ves sus sellos y su última visita.' },
    { key: 'wallet', label: 'En su Wallet', says: 'La tarjeta vive en su móvil, junto a sus entradas. No se pierde ni se olvida en casa.' },
    { key: 'stamp', label: 'Un sello por visita', says: 'Enseña el QR de su tarjeta y el camarero lo escanea: el sello entra al momento.', owner: 'Se da desde la app del local: escanear y listo.' },
    { key: 'near', label: 'Se acuerda de volver', says: 'Al pasar cerca, su móvil le recuerda la tarjeta y cuánto le falta.', owner: 'Y puedes mandar un aviso a todos tus miembros desde la app.' },
    { key: 'reward', label: 'Su premio', says: `Al sello ${stamps}, ${r}. Lo canjea con el mismo QR y la tarjeta vuelve a empezar.` },
  ];
}

const GROUPS: Array<{ title: string; keys: LoyaltyKey[] }> = [
  { title: 'Consigue su tarjeta', keys: ['poster', 'landing', 'wallet'] },
  { title: 'Y vuelve', keys: ['stamp', 'near', 'reward'] },
];

export function loyaltyParts(): LoyaltyPart[] {
  return GROUPS.map((g, i) => ({ n: i + 1, of: GROUPS.length, title: g.title, keys: g.keys }));
}

/** El sello que entra en la animación: de `from` a `from + 1`, dejando sitio para «te faltan…». */
export function stampFrom(stamps: number): number {
  return Math.max(1, stamps - 3);
}
