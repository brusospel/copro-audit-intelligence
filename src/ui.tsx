// Briques communes : icônes, champs, tableaux triables, boîtes de dialogue.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { direCertitude, certitude } from "./confiance.ts";
import { GRAVITES, type Constat, type Gravite } from "./controles.ts";
import { date, euros } from "./format.ts";
import { lireMontant } from "./lecture.ts";
import { direLu, type Ligne } from "./lectures.ts";
import type { Ecriture, Mouvement } from "./modele.ts";

/** Icônes en tracés, sur une grille de 24. */
export const G = {
  accueil: "M3 11.5 12 4l9 7.5M5.5 9.5V20h4.7v-6h3.6v6h4.7V9.5", alerte: "M12 3.5 22 20.5H2ZM12 10v4.8M12 17.7v.1", liste: "M4 20V10M10 20V4M16 20v-8M21 20H3",
  banque: "M3 9.5 12 4l9 5.5ZM5.5 9.5V17M10 9.5V17M14 9.5V17M18.5 9.5V17M3 20h18",
  gens: "M9 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5ZM2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5M16 4.4a3.75 3.75 0 0 1 0 6.8M18 14.9c2.2.7 3.5 2.5 3.5 5.1",
  taches: "m3 6.5 1.8 1.8L8 5M3 16.5l1.8 1.8L8 15M11.5 7H21M11.5 17H21", livres: "M4 4h4v16H4ZM8 4h4v16H8ZM13.6 5.2l3.8-1 3.9 14.6-3.8 1Z", document: "M6 3h8l5 5v13H6ZM14 3v5h5",
  reglages: "M3 7h9M18 7h3M3 17h3M12 17h9M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z", plus: "M12 5v14M5 12h14", loupe: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 21 21",
  droite: "m9 5 7 7-7 7", gauche: "m15 5-7 7 7 7", coche: "m4 12.5 5.5 5.5L20.5 6.5", croix: "m6 6 12 12M18 6 6 18",
  lien: "M10 14a4.2 4.2 0 0 0 6 0l3.6-3.6a4.2 4.2 0 0 0-6-6L12 6M14 10a4.2 4.2 0 0 0-6 0l-3.6 3.6a4.2 4.2 0 0 0 6 6L12 18", importer: "M4 3.5h16M12 21V8M6.5 13 12 7.5l5.5 5.5", ouvrir: "M10 5H4v15h15v-6M14 4h6v6M20 4l-9 9",
  corbeille: "M4 6.5h16M9 6.5V4h6v2.5M6 6.5 7 20.5h10l1-14M10 10.5v6M14 10.5v6", courrier: "M3 5.5h18v13H3ZM3 6.5l9 7 9-7", rapport: "M6 3h8l5 5v13H6ZM14 3v5h5M9 12.5h7M9 16.5h7",
  enregistrer: "M4 4h13l3 3v13H4ZM8 4v5h7V4M7.5 20v-6.5h9V20", info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5.5M12 7.7v.1", question: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.4 9.5a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 2M12 16.9v.1",
  jauge: "M4.5 18.5a9 9 0 1 1 15 0M12 14l4-5.5M12 14v.1", comparer: "M3 17l5.5-6 4 3.5L21 6M15.5 6H21v5.5", facture: "M5 3v18l2.5-1.6L10 21l2-1.6L14 21l2.5-1.6L19 21V3ZM9 8h6M9 12h6",
  camion: "M2.5 6h11v10.5h-11ZM13.5 10h4l4 3.5v3h-8M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z", sourire: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8 14c1 1.6 2.4 2.4 4 2.4s3-.8 4-2.4M9 9.5v.1M15 9.5v.1",
  bulle: "M4 4.5h16v12h-8l-5 4v-4H4Z", tableau: "M3.5 4.5h17v15h-17ZM3.5 9.5h17M3.5 14.5h17M9.5 4.5v15", historique: "M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5M12 8v4.5l3 2",
};
export const Icone = ({ c }: { c: string }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={c} /></svg>;
export const Badge = ({ g }: { g: Gravite }) => <span className={`badge ${g}`}>{GRAVITES.find(([k]) => k === g)![1]}</span>;
export const Certitude = ({ k }: { k: Constat }) => <span className={`badge certitude ${certitude(k)}`}>{direCertitude(k)}</span>;

export function Choix<T extends string>({ nom, options, valeur, changer }: { nom: string; options: [T, string][]; valeur: T | undefined; changer: (v: T) => void }) {
  return <div className="segments" role="radiogroup" aria-label={nom}>{options.map(([v, texte]) => (
    <label key={v} className={v === valeur ? "actif" : ""}><input type="radio" name={nom} checked={v === valeur} onChange={() => changer(v)} />{texte}</label>))}</div>;
}
export const Liste = ({ nom, options, valeur, changer }: { nom: string; options: [string, string][]; valeur: string; changer: (v: string) => void }) => (
  <select className="seul" aria-label={nom} value={valeur} onChange={(e) => changer(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
);
export const Recherche = ({ valeur, changer, texte }: { valeur: string; changer: (v: string) => void; texte: string }) => (
  <div className="recherche"><Icone c={G.loupe} /><input type="search" aria-label={texte} placeholder={texte} value={valeur} onChange={(e) => changer(e.target.value)} /></div>
);

/** Champ qui n'enregistre qu'à la sortie ou sur Entrée : une frappe ne relance pas tous les contrôles. */
export function Champ({ nom, aide, valeur, changer, type = "text", large }: { nom: string; aide?: string; valeur: string; changer: (v: string) => void; type?: string; large?: boolean }) {
  const [v, setV] = useState(valeur);
  useEffect(() => setV(valeur), [valeur]);
  const garder = () => { if (v !== valeur) changer(v); };
  return <label className={`champ ${large ? "large" : ""}`}><span>{nom}</span>
    <input type={type} value={v} onChange={(e) => setV(e.target.value)} onBlur={garder} onKeyDown={(e) => { if (e.key === "Enter") garder(); }} />{aide && <small>{aide}</small>}</label>;
}
/** Montant en euros, conservé en centimes. Vide = inconnu. */
export function ChampMontant({ nom, aide, valeur, changer }: { nom: string; aide?: string; valeur: number | null; changer: (c: number | null) => void }) {
  const ecrire = (c: number | null) => (c === null ? "" : (c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 }));
  const [v, setV] = useState(ecrire(valeur)), [faux, setFaux] = useState(false);
  useEffect(() => { setV(ecrire(valeur)); setFaux(false); }, [valeur]);
  const garder = () => {
    const c = v.trim() ? lireMontant(v) : null;
    if (v.trim() && c === null) return setFaux(true);
    setFaux(false); setV(ecrire(c));
    if (c !== valeur) changer(c);
  };
  return <label className="champ montant"><span>{nom}</span>
    <input inputMode="decimal" placeholder="0,00 €" aria-invalid={faux} value={v} onChange={(e) => setV(e.target.value)} onBlur={garder} onKeyDown={(e) => { if (e.key === "Enter") garder(); }} />
    {faux ? <small className="negatif">Écrivez un montant, par exemple 1 250,00.</small> : aide && <small>{aide}</small>}</label>;
}
export const ChampNombre = ({ valeur, changer, ...p }: { nom: string; aide?: string; valeur: number; changer: (n: number) => void }) => (
  <Champ {...p} valeur={valeur ? String(valeur) : ""} changer={(v) => { const n = Number(v.replace(/\s/g, "").replace(",", ".")); changer(Number.isFinite(n) && n > 0 ? n : 0); }} />
);

/** Boîte de dialogue modale native : Échap et focus gérés par le navigateur. */
export function Dialogue({ titre, fermer, classe = "", children }: { titre: string; fermer: () => void; classe?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>("[data-focus]")?.focus(); }, []);
  return <dialog ref={ref} className={classe} onClose={fermer} aria-labelledby="titre-dialogue"><div className="tete-dialogue"><h2 id="titre-dialogue">{titre}</h2><button type="button" className="fermer" aria-label="Fermer" onClick={() => ref.current!.close()}><Icone c={G.croix} /></button></div>{children}</dialog>;
}
export const Rien = ({ titre, children }: { titre: string; children?: ReactNode }) => (
  <div className="rien"><svg viewBox="0 0 120 70" aria-hidden="true"><rect x="22" y="14" width="76" height="56" rx="6" /><path d="M14 18 60 2l46 16Z" />{[32, 53, 74].map((x) => <rect key={x} className="vitre" x={x} y="26" width="14" height="17" rx="4" />)}<rect className="porte" x="53" y="50" width="14" height="20" rx="4" /></svg><h2>{titre}</h2>{children}</div>
);

/* ---- tableau triable */
export interface Colonne<T> { nom: string; /** Aligné à droite. */ d?: boolean; /** Sert au tri et, sans `rendu`, à l'affichage. */ val?: (x: T) => string | number | null | undefined; rendu?: (x: T) => ReactNode; pied?: ReactNode }
export function Tableau<T>({ lignes, colonnes, cle, clic, max = 300, vide = "Aucune ligne." }: { lignes: T[]; colonnes: Colonne<T>[]; cle: (x: T) => string; clic?: (x: T) => void; max?: number; vide?: string }) {
  const [tri, setTri] = useState<{ i: number; sens: 1 | -1 } | null>(null), [limite, setLimite] = useState(max);
  const l = useMemo(() => {
    const f = tri && colonnes[tri.i]?.val;
    if (!f) return lignes;
    return lignes.map((x) => [f(x), x] as const).sort(([a], [b]) => {
      // Les cases vides restent en bas dans les deux sens.
      const va = a ?? "", vb = b ?? "";
      if (va === "" || vb === "") return va === vb ? 0 : va === "" ? 1 : -1;
      return tri.sens * (typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "fr", { numeric: true }));
    }).map(([, x]) => x);
  }, [lignes, tri, colonnes]);
  if (!lignes.length) return <div className="carte"><p className="doux">{vide}</p></div>;
  return <div className="carte cadre"><table>
    <thead><tr>{colonnes.map((c, i) => <th key={i} className={c.d ? "d" : ""} aria-sort={tri?.i === i ? (tri.sens > 0 ? "ascending" : "descending") : undefined}>
      {c.val ? <button onClick={() => setTri((t) => (t?.i === i ? (t.sens === (c.d ? -1 : 1) ? { i, sens: c.d ? 1 : -1 } : null) : { i, sens: c.d ? -1 : 1 }))}>{c.nom}<i aria-hidden="true">{tri?.i === i ? (tri.sens > 0 ? "↑" : "↓") : "↕"}</i></button> : c.nom}</th>)}</tr></thead>
    <tbody>{l.slice(0, limite).map((x) => <tr key={cle(x)} className={clic ? "clic" : ""} tabIndex={clic ? 0 : undefined} onClick={clic && (() => clic(x))} onKeyDown={clic && ((e) => { if (e.key === "Enter" && e.target === e.currentTarget) clic(x); })}>
      {colonnes.map((c, i) => <td key={i} className={c.d ? "d" : ""}>{c.rendu ? c.rendu(x) : c.val?.(x)}</td>)}</tr>)}</tbody>
    {colonnes.some((c) => c.pied !== undefined) && <tfoot><tr>{colonnes.map((c, i) => <td key={i} className={c.d ? "d" : ""}>{c.pied}</td>)}</tr></tfoot>}
  </table>{l.length > limite && <p className="suite"><button className="btn" onClick={() => setLimite(limite + 500)}>Afficher la suite ({(l.length - limite).toLocaleString("fr-FR")} lignes)</button></p>}</div>;
}

/** Ouvre un document dans la visionneuse, depuis n'importe où. */
export const Voir = createContext<(id: string) => void>(() => {});
const MAX = 200;
export const Lu = ({ l }: { l: Ligne }) => (l.lu ? <div className="petit doux">Rectifié. Lu à l'origine : {direLu(l)}</div> : null);
/** rectifier : propose de corriger une erreur de lecture sur chaque ligne. */
const Gestes = ({ l, voir, rectifier }: { l: Ligne; voir: (id: string) => void; rectifier?: (l: Ligne) => void }) => <td className="d">{l.source && <button className="lien" onClick={() => voir(l.source!)}>Source</button>}{rectifier && <> <button className="lien" style={{ marginLeft: 10 }} onClick={() => rectifier(l)}>Mal lu ?</button></>}</td>;
export function TableEcritures({ l, rectifier }: { l: Ecriture[]; rectifier?: (l: Ligne) => void }) {
  const voir = useContext(Voir), gestes = !!rectifier || l.some((e) => e.source);
  return <div className="preuves"><table className="copiable">
    <thead><tr><th>Date</th><th>Compte</th><th>Pièce</th><th>Libellé</th><th className="d">Débit</th><th className="d">Crédit</th>{gestes && <th />}</tr></thead>
    <tbody>{l.slice(0, MAX).map((e) => <tr key={e.id}><td className="num">{date(e.date)}</td><td className="num">{e.compte}</td><td>{e.piece}</td><td>{e.libelle}{e.tiers && <div className="doux petit">{e.tiers}</div>}<Lu l={e} /></td>
      <td className="d">{e.debit ? euros(e.debit) : ""}</td><td className="d">{e.credit ? euros(e.credit) : ""}</td>{gestes && <Gestes l={e} voir={voir} rectifier={rectifier} />}</tr>)}</tbody>
  </table>{l.length > MAX && <p className="doux petit">Les {MAX} premières lignes sur {l.length}.</p>}</div>;
}
export function TableBanque({ l, rectifier }: { l: Mouvement[]; rectifier?: (l: Ligne) => void }) {
  const voir = useContext(Voir), gestes = !!rectifier || l.some((e) => e.source);
  return <div className="preuves"><table className="copiable">
    <thead><tr><th>Date</th><th>Libellé du relevé</th><th className="d">Montant</th>{gestes && <th />}</tr></thead>
    <tbody>{l.slice(0, MAX).map((m) => <tr key={m.id}><td className="num">{date(m.date)}</td><td>{m.libelle}<Lu l={m} /></td><td className="d">{euros(m.montant)}</td>{gestes && <Gestes l={m} voir={voir} rectifier={rectifier} />}</tr>)}</tbody>
  </table></div>;
}
/** Anomalies en liste courte, chacune ouvrant sa fiche. */
export const Constats = ({ l, ouvrir, sombre }: { l: Constat[]; ouvrir: (k: Constat) => void; sombre?: (k: Constat) => boolean }) => (
  <ul className="lignes">{l.map((k) => <li key={k.id}><button className="rang" onClick={() => ouvrir(k)}><i className={`puce ${k.gravite}`} /><span className={`qui ${sombre?.(k) ? "doux" : ""}`}>{k.titre}</span>{k.enjeu ? <b className="num">{euros(k.enjeu)}</b> : null}<Icone c={G.droite} /></button></li>)}</ul>
);

/** Petite pluie de confettis quand un point est réglé. */
export function feter(x: number, y: number) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (let i = 0; i < 26; i++) {
    const s = document.createElement("i"), a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 110;
    s.className = "confetti"; s.style.cssText = `left:${x}px;top:${y}px;background:${["#ffc53d", "#ff6b4a", "#1fa971", "#5b9dff"][i % 4]}`;
    document.body.append(s);
    s.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r - 40}px) rotate(${r * 4}deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${Math.cos(a) * r * 1.2}px, ${Math.sin(a) * r + 90}px) rotate(${r * 7}deg)`, opacity: 0 }], { duration: 950 + Math.random() * 400, easing: "cubic-bezier(.15,.7,.4,1)" }).onfinish = () => s.remove();
  }
}
