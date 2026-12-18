const precis = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const entier = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const moins = (s: string) => s.replace("-", "−");

/** Tous les montants de l'application sont des entiers, en centimes. */
export const euros = (c: number) => moins(precis.format((c || 0) / 100));
export const eurosRonds = (c: number) => moins(entier.format(Math.round(c / 100) || 0));
export const pourcent = (x: number, d = 0) => `${moins((x * 100).toLocaleString("fr-FR", { maximumFractionDigits: d }))} %`;
export const ecart = (x: number) => { const r = Math.round(x * 100) / 100 || 0; return (r > 0 ? "+" : "") + pourcent(r); };
export const date = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
export const pluriel = (n: number, mot: string, plus = mot + "s") => `${n.toLocaleString("fr-FR")} ${n > 1 ? plus : mot}`;

export function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const connus = new Map<string, number>();
function enJours(d: string): number {
  let n = connus.get(d);
  if (n === undefined) connus.set(d, (n = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5));
  return n;
}
/** Nombre de jours de a vers b (négatif si b précède a). */
export const jours = (a: string, b: string) => enJours(b) - enJours(a);
export const plusJours = (d: string, n: number) => new Date((enJours(d) + n) * 864e5).toISOString().slice(0, 10);
export const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
