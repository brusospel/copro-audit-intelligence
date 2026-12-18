// Les anomalies : une liste filtrable à gauche, la fiche d'enquête à droite.
import { useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { SUSPECTES, type Cible, type Commun } from "./commun.ts";
import { certitude, confiance, type Certitude as Degre } from "./confiance.ts";
import { aTraiter, FAMILLES, GRAVITES, type Constat, type Famille } from "./controles.ts";
import { EN_CLAIR, nomRef } from "./droit.ts";
import { aujourdhui, date, euros, pluriel, sansAccent } from "./format.ts";
import { attente, changerStatut, critereDe, CRITERES, enRetard } from "./indice.ts";
import { DialogueLecture } from "./Lecture.tsx";
import { rectifier, retablir, type Ligne } from "./lectures.ts";
import type { Statut, Suivi } from "./modele.ts";
import { nomType } from "./pieces.ts";
import { estDouble } from "./pointage.ts";
import { STATUTS } from "./rapport.ts";
import { Badge, Certitude, Choix, feter, G, Icone, Liste, Recherche, Rien, TableBanque, TableEcritures, Voir } from "./ui.tsx";

type Filtre = "ouvertes" | "attente" | "classees" | "toutes";
type Feu = "" | "rouge" | "orange";
const grave = (k: Constat) => k.gravite === "critique" || k.gravite === "majeure";

export function PageAnomalies({ b, ex, modifier, modifierDossier, aller, cible }: Commun & { cible: Cible }) {
  const [famille, setFamille] = useState<string>(cible.famille ?? ""), [filtre, setFiltre] = useState<Filtre>(cible.code ? "toutes" : cible.attente ? "attente" : "ouvertes"), [q, setQ] = useState(cible.q ?? ""), [feu, setFeu] = useState<Feu>("");
  const [degre, setDegre] = useState<string>(cible.certitude ?? ""), [tri, setTri] = useState("risque"), [mini, setMini] = useState("0"), [choix, setChoix] = useState(cible.constat ?? ""), [special, setSpecial] = useState(!!(cible.code || cible.critere || cible.groupe));
  const actif = useRef<HTMLButtonElement>(null), jour = aujourdhui(), mots = sansAccent(q).split(/\s+/).filter(Boolean);
  useEffect(() => { actif.current?.scrollIntoView({ block: "nearest" }); }, []);
  const suivi = (k: Constat) => filtre === "toutes" || (filtre === "attente" ? attente(ex.suivis[k.id], jour) !== null : aTraiter(ex, k) === (filtre === "ouvertes"));
  const sansFeu = b.constats.filter((k) => suivi(k) && (!special || ((!cible.code || k.code === cible.code) && (!cible.critere || critereDe(k) === cible.critere) && (!cible.groupe || (cible.groupe === "doubles" ? estDouble(k) : SUSPECTES.has(k.code)))))
    && (!famille || k.famille === famille) && (!degre || certitude(k) === degre) && (k.enjeu ?? 0) >= +mini * 100 && mots.every((m) => sansAccent(`${k.titre} ${k.detail} ${k.ecritures.map((e) => `${e.tiers} ${e.piece}`).join(" ")}`).includes(m)));
  const l = sansFeu.filter((k) => !feu || (k.gravite !== "info" && grave(k) === (feu === "rouge")) || k.id === choix);
  if (choix && !l.some((k) => k.id === choix)) { const c = b.constats.find((k) => k.id === choix); if (c) l.unshift(c); }
  if (tri === "montant") l.sort((x, y) => (y.enjeu ?? 0) - (x.enjeu ?? 0));
  if (tri === "confiance") l.sort((x, y) => confiance(y) - confiance(x));
  const k = l.find((x) => x.id === choix) ?? l[0], groupes: [string, Constat[]][] = tri === "risque" ? GRAVITES.map(([g, nom]) => [nom, l.filter((x) => x.gravite === g)]) : [[tri === "montant" ? "Du plus gros montant au plus petit" : "Du plus certain au moins certain", l]];
  const impossibles = b.controles.filter((c) => c.etat === "impossible" && !c.manque.startsWith("Remplacé")).length, bons = b.controles.filter((c) => c.etat === "ok").length;
  const voyant = (cle: Feu, classe: string, n: number, texte: string) => <button className={`feu ${classe} ${feu === cle ? "actif" : ""}`} aria-pressed={feu === cle} onClick={() => { setFeu(feu === cle ? "" : cle); setChoix(""); }}><span className="chiffre num">{n}</span>{texte}</button>;
  return <>
    <div className="feux">
      {voyant("rouge", "alerte", sansFeu.filter(grave).length, "Anomalies importantes")}{voyant("orange", "attention", sansFeu.filter((x) => x.gravite === "mineure").length, "Points à vérifier")}
      <button className="feu ok" onClick={() => aller("controles")}><span className="chiffre num">{bons}</span>Contrôles cohérents</button><button className="feu neutre" onClick={() => aller("controles")}><span className="chiffre num">{impossibles}</span>Données manquantes</button>
    </div>
    <div className="filtres">
      <Choix nom="Suivi" options={[["ouvertes", "À traiter"], ["attente", "En attente"], ["classees", "Classées"], ["toutes", "Toutes"]]} valeur={filtre} changer={(f) => { setFiltre(f); setChoix(""); }} />
      <Recherche valeur={q} changer={setQ} texte="Fournisseur, pièce, mot" />
      <Liste nom="Domaine" valeur={famille} changer={(v) => { setFamille(v); setChoix(""); }} options={[["", "Tous les domaines"], ...FAMILLES as [Famille, string][]]} />
      <Liste nom="Certitude" valeur={degre} changer={(v) => { setDegre(v); setChoix(""); }} options={[["", "Toute certitude"], ["etabli", "Fait établi"], ["probable", "Probable"], ["verifier", "Simple point à vérifier"]] satisfies [Degre | "", string][]} />
      <Liste nom="Montant" valeur={mini} changer={(v) => { setMini(v); setChoix(""); }} options={[["0", "Tout montant"], ["100", "Plus de 100 €"], ["500", "Plus de 500 €"], ["1000", "Plus de 1 000 €"], ["5000", "Plus de 5 000 €"]]} />
      <Liste nom="Ordre" valeur={tri} changer={setTri} options={[["risque", "Par risque"], ["montant", "Par montant"], ["confiance", "Par confiance"]]} />
      {special && <button className="btn" onClick={() => setSpecial(false)}><Icone c={G.croix} />{cible.critere ? CRITERES.find(([c]) => c === cible.critere)![1] : cible.groupe === "doubles" ? "Doublons" : cible.groupe ? "Factures à examiner" : "Un seul contrôle"}</button>}
    </div>
    {!k ? <div className="carte"><Rien titre={filtre === "ouvertes" && b.constats.length ? "Rien à traiter ici" : "Aucune anomalie"}><p>{b.controles.some((c) => c.etat !== "impossible") ? "Changez les filtres pour en voir d'autres." : "Importez des documents pour lancer les contrôles."}</p></Rien></div>
      : <div className="volets">
        <div className="carte menu">{groupes.map(([nom, du]) => du.length ? <section key={nom}><h3>{nom} ({du.length})</h3>{du.map((x) => (
          <button key={x.id} ref={x === k ? actif : undefined} className={`${x === k ? "actif" : ""} ${aTraiter(ex, x) ? "" : "traitee"}`} aria-current={x === k} onClick={() => setChoix(x.id)}>
            <i className={`puce ${x.gravite}`} /><span className="qui"><span className="fort">{x.titre}</span><br /><span className="doux petit">{FAMILLES.find(([f]) => f === x.famille)![1]}{ex.suivis[x.id] ? `, ${STATUTS.find(([s]) => s === ex.suivis[x.id].statut)![1].toLowerCase()}` : ""}</span>{enRetard(ex.suivis[x.id], jour) && <> <span className="badge alerte">{attente(ex.suivis[x.id], jour)} jours sans réponse</span></>}</span></button>))}</section> : null)}</div>
        <Fiche key={k.id} k={k} b={b} modifierDossier={modifierDossier} suivi={ex.suivis[k.id]} aller={aller} changer={(s, m) => { setChoix(k.id); modifier({ suivis: { ...ex.suivis, [k.id]: s } }, m); }} />
      </div>}
  </>;
}

function Fiche({ k, b, suivi, changer, aller, modifierDossier }: { k: Constat; b: Commun["b"]; modifierDossier: Commun["modifierDossier"]; suivi?: Suivi; changer: (s: Suivi, message?: string) => void; aller: Commun["aller"] }) {
  const voir = useContext(Voir), [texte, setTexte] = useState(""), [malLue, setMalLue] = useState<Ligne | null>(null), statut = suivi?.statut ?? "ouverte", jour = aujourdhui(), depuis = attente(suivi, jour), base: Suivi = { ...suivi, statut, note: suivi?.note ?? "" };
  const docs = k.pieces.flatMap((i) => b.ctx.docs.find((p) => p.id === i) ?? []), fournisseur = k.ecritures.find((e) => e.tiers)?.tiers, c = confiance(k);
  const regler = (s: Statut, e: MouseEvent) => {
    if ((s === "justifiee" || s === "corrigee") && statut !== s) { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); feter(r.left + r.width / 2, r.top); }
    changer(changerStatut(base, s, jour), `${STATUTS.find(([x]) => x === s)![1]} : ${k.titre}`);
  };
  const commenter = () => { if (!texte.trim()) return; changer({ ...base, commentaires: [...(suivi?.commentaires ?? []), { date: jour, texte: texte.trim() }] }, `Commentaire ajouté : ${k.titre}`); setTexte(""); };
  // Une ligne citée peut venir d'un autre exercice que celui de l'anomalie.
  const exerciceDe = (l: Ligne) => [b.ctx.ex, ...b.ctx.dossier.exercices].find((e) => (e.ecritures as Ligne[]).includes(l) || (e.mouvements as Ligne[]).includes(l))?.id ?? "";
  return <article className="carte detail">
    {malLue && <DialogueLecture l={malLue} fermer={() => setMalLue(null)} rectifier={(x) => { const id = exerciceDe(malLue); setMalLue(null); modifierDossier((d) => rectifier(d, id, malLue.id, x), "Lecture rectifiée. Les contrôles sont refaits."); }} retablir={() => { const id = exerciceDe(malLue); setMalLue(null); modifierDossier((d) => retablir(d, id, malLue.id), "Lecture d'origine rétablie."); }} />}
    <div><div className="haut"><Badge g={k.gravite} /><Certitude k={k} /><span className="doux">{FAMILLES.find(([f]) => f === k.famille)![1]}</span></div><h2>{k.titre}</h2></div>
    <div className="parts">{k.enjeu ? <div><span className="chiffre num">{euros(k.enjeu)}</span><span className="petit doux">en jeu</span></div> : null}
      <div className="confiance"><span className="doux">Confiance</span><span className="piste"><i style={{ width: `${c}%` }} /></span><b className="num">{c} %</b></div></div>
    <p className="copiable">{k.detail}</p>
    <div className="encadre"><h3>À vérifier</h3><p className="copiable">{k.action}</p></div>
    {docs.length > 0 && <div><h3>Documents</h3><div className="vignettes">{docs.slice(0, 24).map((p) => <button className="ref" key={p.id} onClick={() => voir(p.id)}><Icone c={G.facture} /><span><span className="fort">{p.nom}</span><br /><span className="doux petit">{nomType(p.type)}{p.champs.ttc ? `, ${euros(p.champs.ttc)}` : ""}</span></span></button>)}</div></div>}
    {k.ecritures.length > 0 && <div><h3>Dans les comptes du syndic</h3><TableEcritures l={k.ecritures} rectifier={setMalLue} /></div>}
    {k.banque.length > 0 && <div><h3>Sur les relevés de banque</h3><TableBanque l={k.banque} rectifier={setMalLue} /></div>}
    {(k.poste || fournisseur) && <div className="actions">{k.poste && <button className="btn" onClick={() => aller("postes", { poste: k.poste })}><Icone c={G.liste} />Poste {k.poste}</button>}{fournisseur && <button className="btn" onClick={() => aller("fournisseurs", { fournisseur })}><Icone c={G.camion} />{fournisseur}</button>}</div>}
    <div><h3>Votre suivi</h3><div className="segments" role="radiogroup" aria-label="Statut">{STATUTS.map(([s, nom]) => <label key={s} className={s === statut ? "actif" : ""} onClick={(e) => { if (e.target === e.currentTarget) regler(s, e); }}><input type="radio" name="Statut" checked={s === statut} onChange={() => {}} />{nom}</label>)}</div>
      {statut !== "ouverte" && <div className="grille-champs" style={{ marginTop: 12, maxWidth: 440 }}>
        <label className="champ"><span>Demandé au syndic le</span><input type="date" max={jour} value={suivi?.demandeLe ?? ""} onChange={(e) => changer({ ...base, demandeLe: e.target.value || undefined, reponduLe: e.target.value ? suivi?.reponduLe : undefined })} /></label>
        <label className="champ"><span>Réponse reçue le</span><input type="date" min={suivi?.demandeLe} max={jour} disabled={!suivi?.demandeLe} value={suivi?.reponduLe ?? ""} onChange={(e) => changer({ ...base, reponduLe: e.target.value || undefined })} /></label></div>}
      {depuis !== null && <p className={enRetard(suivi, jour) ? "negatif" : "doux"} style={{ marginTop: 8 }}>{depuis ? `Sans réponse depuis ${pluriel(depuis, "jour")}.` : "Demandé aujourd'hui."}{enRetard(suivi, jour) ? " La lettre de relance est prête, page Rapport." : ""}</p>}</div>
    <div><h3>Commentaires</h3>
      {(suivi?.commentaires?.length || suivi?.note) ? <div className="bulles">{suivi.note && <div className="bulle copiable">{suivi.note}</div>}{suivi.commentaires?.map((x, n) => <div className="bulle copiable" key={n}>{x.texte}<div className="doux petit">{date(x.date)} <button className="lien" onClick={() => changer({ ...base, commentaires: suivi.commentaires!.filter((_, m) => m !== n) }, "Commentaire supprimé.")}>Supprimer</button></div></div>)}</div> : null}
      <div className="ecrire"><textarea aria-label="Nouveau commentaire" placeholder="Réponse du syndic, décision du conseil…" value={texte} onChange={(e) => setTexte(e.target.value)} /><button className="btn" disabled={!texte.trim()} onClick={commenter}>Ajouter</button></div></div>
    <div><h3>Ce que dit la loi</h3><div className="refs">{k.refs.map((r) => <button key={r} className="ref" onClick={() => aller("droit", { article: r })}><Icone c={G.livres} /><span className="qui"><span className="fort">{nomRef(r)}</span>{EN_CLAIR[r] && <><br /><span className="doux">{EN_CLAIR[r]}</span></>}</span></button>)}</div></div>
  </article>;
}
