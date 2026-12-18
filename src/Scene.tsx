// L'immeuble sous un ciel dont la météo suit l'indice. Chaque fenêtre est un poste, chaque boutique un domaine ; l'ascenseur suit l'avancement de l'audit.
import { aTraiter, type Bilan, type Famille, type Poste } from "./controles.ts";
import { eurosRonds, pluriel } from "./format.ts";
import type { Niveau } from "./indice.ts";

const COURTS: Record<string, string> = {
  "601": "Eau", "602": "Électricité", "603": "Chauffage", "604": "Produits", "605": "Matériel", "606": "Fournitures", "611": "Nettoyage", "612": "Loc. immo.", "613": "Locations", "614": "Maintenance", "615": "Réparations", "616": "Assurance",
  "621": "Syndic", "622": "Syndic +", "623": "Intervenants", "624": "Conseil", "632": "Balayage", "633": "Taxe fonc.", "634": "Taxes", "641": "Salaires", "642": "Cotisations", "643": "Taxe sal.", "644": "Personnel",
  "65": "Délégation", "661": "Emprunt", "662": "Agios", "671": "Travaux", "672": "Urgences", "673": "Études", "674": "Trav. délég.", "677": "Pertes", "678": "Exception.", "68": "Dépréciat.",
};
const ETAGES = [/^6[5-8]/, /^6[34]/, /^62/, /^61/, /^60/];
const BOUTIQUES: [Famille, string][] = [["banque", "Banque"], ["comptabilite", "Écritures"], ["fournisseurs", "Pièces"], ["coproprietaires", "Habitants"], ["travaux", "Travaux"], ["gouvernance", "Obligations"]];
export type Meteo = "soleil" | "eclaircies" | "nuages" | "orage" | "brume";
export const meteo = (note: number | null): [Meteo, string] => (note === null ? ["brume", "Brume : trop peu de données"] : note >= 85 ? ["soleil", "Grand soleil"] : note >= 65 ? ["eclaircies", "Éclaircies"] : note >= 45 ? ["nuages", "Temps couvert"] : ["orage", "Avis d'orage"]);
interface Vitre { cle: string; nom: string; valeur: string; etat: Niveau | "vide"; dit: string; ouvrir: () => void }

const Nuage = ({ x, y, e, n }: { x: number; y: number; e: number; n: number }) => <g transform={`translate(${x} ${y}) scale(${e})`}><path className={`nuage n${n}`} d="M18 44a16 16 0 0 1 2-32 24 24 0 0 1 45-3 19 19 0 0 1 25 17 10 10 0 0 1-3 18Z" /></g>;

export function Ciel({ note }: { note: number | null }) {
  const [m] = meteo(note);
  return <svg className="ciel" viewBox="0 0 1200 520" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
    {(m === "soleil" || m === "eclaircies") && <g className="soleil"><circle cx="1060" cy="104" r="92" opacity=".28" /><circle cx="1060" cy="104" r="58" /></g>}
    {m !== "soleil" && <><Nuage x={930} y={84} e={1.7} n={1} /><Nuage x={430} y={44} e={1.25} n={2} /></>}
    {(m === "nuages" || m === "orage" || m === "brume") && <><Nuage x={640} y={20} e={1.9} n={3} /><Nuage x={1060} y={190} e={1.3} n={2} /><Nuage x={390} y={170} e={1} n={1} /></>}
    {m === "soleil" && <Nuage x={430} y={60} e={1} n={2} />}
    {m === "orage" && <g className="pluie">{Array.from({ length: 34 }, (_, i) => <line key={i} x1={390 + ((i * 97) % 800)} x2={383 + ((i * 97) % 800)} y1="-30" y2="-8" style={{ animationDelay: `${-((i * 37) % 100) / 70}s` }} />)}</g>}
    <path className="colline" d="M0 470Q260 400 560 452T1200 420V520H0Z" />
  </svg>;
}

export function Immeuble({ b, etape, etapes, ouvrirPoste, ouvrirFamille }: { b: Bilan; etape: number; etapes: string[]; ouvrirPoste: (p: Poste) => void; ouvrirFamille: (f: Famille) => void }) {
  const ex = b.ctx.ex, dire = (n: number) => (n ? pluriel(n, "anomalie") : "rien à signaler");
  const etages = ETAGES.map((motif) => b.postes.filter((p) => motif.test(p.compte) && p.etat !== "vide").map((p): Vitre => ({
    cle: p.compte, nom: COURTS[p.compte] ?? p.compte, valeur: eurosRonds(p.realise), etat: p.etat, ouvrir: () => ouvrirPoste(p), dit: `${p.nom}, ${eurosRonds(p.realise)}, ${dire(p.constats.filter((k) => k.gravite !== "info" && aTraiter(ex, k)).length)}`,
  }))).filter((e) => e.length);
  const boutiques = BOUTIQUES.map(([f, nom]): Vitre => {
    const l = b.constats.filter((k) => k.famille === f && k.gravite !== "info" && aTraiter(ex, k)), verifie = b.controles.some((c) => c.controle.famille === f && c.etat !== "impossible");
    return { cle: f, nom, valeur: l.length ? `${l.length} à voir` : verifie ? "Tout va bien" : "Non vérifié", etat: l.some((k) => k.gravite === "critique" || k.gravite === "majeure") ? "alerte" : l.length ? "attention" : verifie ? "ok" : "vide", dit: `${nom}, ${verifie ? dire(l.length) : "non vérifié"}`, ouvrir: () => ouvrirFamille(f) };
  });
  const L = 640, X = 24, W = 540, H = 60, y0 = 66, rez = y0 + etages.length * H, bas = rez + 84, course = bas - 50 - (y0 + 6), yCabine = bas - 46 - (course * etape) / Math.max(1, etapes.length - 1);
  const bouton = (v: Vitre) => ({ className: `fenetre ${v.etat}`, role: "button", tabIndex: 0, "aria-label": v.dit, onClick: v.ouvrir, onKeyDown: (t: React.KeyboardEvent) => { if (t.key === "Enter" || t.key === " ") { t.preventDefault(); v.ouvrir(); } } });
  const couper = (s: string, w: number) => { const place = Math.floor((w - 10) / 6.1); return s.length > place ? `${s.slice(0, place - 1)}…` : s; };
  return <svg className="immeuble" viewBox={`0 0 ${L} ${bas + 14}`} role="group" aria-label="Postes de charges et domaines contrôlés">
    <path className="toit" d={`M${X - 8} ${y0} L${X + 22} 20 Q${X + 25} 14 ${X + 32} 14 H${X + W - 32} Q${X + W - 25} 14 ${X + W - 22} 20 L${X + W + 8} ${y0} Z`} />
    {[90, 420].map((x) => <g key={x} className="cheminee"><rect x={X + x} y="0" width="34" height="18" rx="2" /></g>)}
    {[150, 270, 390].map((x) => <g key={x}><circle className="lucarne" cx={X + x} cy="41" r="13" /><path className="croisillon" d={`M${X + x} 28v26M${X + x - 13} 41h26`} /></g>)}
    <rect className="mur" x={X} y={y0} width={W} height={bas - y0} />
    {etages.map((e, i) => { const y = y0 + i * H, ec = 10, w = Math.min(124, (W - 28 - (e.length - 1) * ec) / e.length), x1 = X + (W - e.length * w - (e.length - 1) * ec) / 2; return <g key={i}>
      <rect className="corniche" x={X - 5} y={y - 3} width={W + 10} height="6" rx="3" />
      {e.map((v, k) => { const x = x1 + k * (w + ec); return <g key={v.cle} {...bouton(v)}><title>{v.dit}</title><path className="vitre" d={`M${x} ${y + 50}V${y + 22}q0 -10 10 -10h${w - 20}q10 0 10 10V${y + 50}Z`} /><rect className="appui" x={x - 3} y={y + 50} width={w + 6} height="4" rx="2" />
        <text x={x + w / 2} y={y + 29} textAnchor="middle">{couper(v.nom, w)}</text><text className="prix num" x={x + w / 2} y={y + 44} textAnchor="middle">{v.valeur}</text></g>; })}</g>; })}
    <rect className="corniche" x={X - 5} y={rez - 3} width={W + 10} height="6" rx="3" />
    {boutiques.map((v, k) => { const w = (W - 14 * 2 - 5 * 8) / 6, x = X + 14 + k * (w + 8), y = rez + 10; return <g key={v.cle} {...bouton(v)}><title>{v.dit}</title><rect className="vitre" x={x} y={y + 14} width={w} height={bas - y - 14} rx="3" />
      <g className="store">{Array.from({ length: 5 }, (_, i) => <path key={i} className={i % 2 ? "raie" : ""} d={`M${x - 2 + (i * (w + 4)) / 5} ${y}h${(w + 4) / 5}v15a${(w + 4) / 10} 6 0 0 1 ${-(w + 4) / 5} 0Z`} />)}</g>
      <text x={x + w / 2} y={y + 42} textAnchor="middle">{couper(v.nom, w + 6)}</text><text className="prix" x={x + w / 2} y={y + 57} textAnchor="middle">{v.valeur}</text></g>; })}
    <g aria-label={`Ascenseur : étape ${etape + 1} sur ${etapes.length}, ${etapes[etape]}`} role="img"><rect className="cage" x={X + W + 6} y={y0 + 2} width="46" height={bas - y0 - 2} rx="8" /><line className="cable" x1={X + W + 29} x2={X + W + 29} y1={y0 + 4} y2={yCabine} />
      {etapes.map((e, i) => <circle key={e} className={i <= etape ? "palier fait" : "palier"} cx={X + W + 60} cy={bas - 26 - (course * i) / (etapes.length - 1)} r="4" />)}
      <g className="cabine" style={{ transform: `translateY(${yCabine}px)` }}><rect x={X + W + 10} y="0" width="38" height="42" rx="6" /><circle cx={X + W + 29} cy="15" r="6" /><path d={`M${X + W + 18} 38a11 12 0 0 1 22 0Z`} /></g></g>
    <path className="trottoir" d={`M0 ${bas}H${L}v14H0Z`} />
  </svg>;
}
