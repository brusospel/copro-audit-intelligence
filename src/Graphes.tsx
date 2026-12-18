// Deux formes de graphique suffisent : des colonnes par année et une mini-courbe.
import { useState } from "react";
import { euros, eurosRonds } from "./format.ts";

export interface Barre { nom: string; valeur: number; /** Trait de repère, le budget par exemple. */ repere?: number | null; alerte?: boolean; clic?: () => void }
export function Colonnes({ l, titre, repere, haut = 190, large: L = 560 }: { l: Barre[]; titre: string; repere?: string; haut?: number; large?: number }) {
  const [vu, setVu] = useState<number | null>(null), bas = 26, tete = 26, max = Math.max(1, ...l.flatMap((b) => [b.valeur, b.repere ?? 0])), pas = (L - 16) / l.length, w = Math.min(64, pas * 0.56);
  const y = (v: number) => tete + (haut - tete - bas) * (1 - Math.max(0, v) / max);
  return <figure className="graphe">
    <svg viewBox={`0 0 ${L} ${haut}`} role="img" aria-label={`${titre} : ${l.map((b) => `${b.nom}, ${euros(b.valeur)}`).join(" ; ")}`}>
      <line className="axe" x1="0" x2={L} y1={haut - bas} y2={haut - bas} />
      {l.map((b, i) => { const x = 8 + pas * i + (pas - w) / 2, t = y(b.valeur), h = Math.max(0, haut - bas - t), r = Math.min(6, h); return (
        <g key={b.nom} className={b.clic ? "clic" : ""} onMouseEnter={() => setVu(i)} onMouseLeave={() => setVu(null)} onClick={b.clic}>
          <rect x={8 + pas * i} y="0" width={pas} height={haut} fill="transparent" />
          <path className={`colonne ${b.alerte ? "alerte" : ""} ${vu === i ? "vue" : ""}`} d={`M${x} ${haut - bas}V${t + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${haut - bas}Z`} />
          {b.repere ? <line className="repere" x1={x - 7} x2={x + w + 7} y1={y(b.repere)} y2={y(b.repere)} /> : null}
          <text className="valeur num" x={x + w / 2} y={Math.min(t, b.repere ? y(b.repere) : t) - 8} textAnchor="middle">{eurosRonds(b.valeur)}{b.alerte ? " ▲" : ""}</text><text x={x + w / 2} y={haut - 8} textAnchor="middle">{b.nom}</text></g>); })}
    </svg>
    <figcaption className="petit doux">{vu !== null ? <><b>{l[vu].nom}</b> : {euros(l[vu].valeur)}{l[vu].repere ? `, ${repere} ${euros(l[vu].repere!)}` : ""}</> : repere && l.some((b) => b.repere) ? <><i className="trait" /> {repere}</> : " "}</figcaption>
  </figure>;
}
/** Courbe miniature, sans axe : elle accompagne toujours les chiffres. */
export function Mini({ l }: { l: number[] }) {
  if (l.length < 2) return null;
  const max = Math.max(...l, 1), p = l.map((v, i) => [4 + (i * 72) / (l.length - 1), 22 - (18 * Math.max(0, v)) / max]);
  return <svg className="mini" viewBox="0 0 80 26" aria-hidden="true"><polyline points={p.map((x) => x.join()).join(" ")} /><circle cx={p.at(-1)![0]} cy={p.at(-1)![1]} r="3.2" /></svg>;
}
/** Anneau de la note sur 100. */
export function Anneau({ note, taille = 150 }: { note: number | null; taille?: number }) {
  const c = 2 * Math.PI * 42;
  return <svg className={`anneau ${note === null ? "vide" : note >= 85 ? "ok" : note >= 65 ? "attention" : "alerte"}`} width={taille} height={taille} viewBox="0 0 100 100" role="img" aria-label={note === null ? "Pas encore de note" : `${note} sur 100`}>
    <circle cx="50" cy="50" r="42" /><circle className="part" cx="50" cy="50" r="42" strokeDasharray={`${(c * (note ?? 0)) / 100} ${c}`} transform="rotate(-90 50 50)" style={{ opacity: note ? 1 : 0 }} />
    <text x="50" y="58" textAnchor="middle">{note ?? "?"}</text><text className="cent" x="50" y="72" textAnchor="middle">sur 100</text></svg>;
}
