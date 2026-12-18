// Comparer et corriger : autant d'exercices que voulu, côte à côte. Les corrections se posent sur les comptes sans les modifier.
import { useEffect, useMemo, useRef, useState } from "react";
import { nomCourt, nomExercice, toutAnalyser } from "./analyses.ts";
import type { Cible, Commun } from "./commun.ts";
import { comparerPlusieurs, type CasePoste, type ControleCompare } from "./comparaison.ts";
import { FAMILLES } from "./controles.ts";
import { appliquer, cleCorrection, corriger, decrire, origineDe, proposer, remonter, retirer, type Origine } from "./corrections.ts";
import { aujourdhui, date, ecart, euros, eurosRonds, pluriel } from "./format.ts";
import { lireMontant } from "./lecture.ts";
import { DialogueLecture, FormLecture } from "./Lecture.tsx";
import { direLu, estMouvement, rectifiees, rectifier, retablir, type Rectifiee } from "./lectures.ts";
import type { Correction, Dossier, Ecriture, Exercice } from "./modele.ts";
import { compteOfficiel, estCharge, nomCompte, normaliserCompte, posteDe } from "./plan.ts";
import { Badge, Choix, Dialogue, G, Icone, Lu, Rien } from "./ui.tsx";

interface Props { dossier: Dossier; modifierDossier: Commun["modifierDossier"]; aller: Commun["aller"]; ouvrir: (exerciceId: string, cible: Cible) => void }
type Vue = "ecarts" | "postes" | "controles" | "corrections";
type Fiche = { ecart: string } | { poste: string };
interface Cote { x: Exercice; l: Origine[]; k?: CasePoste }
const ETATS: Record<ControleCompare["etat"], [string, string]> = { repetee: ["Répétée", "alerte"], nouvelle: ["Nouvelle", "attention"], disparue: ["Disparue", "ok"], inconnue: ["Non comparable", "neutre"] };
const signe = (c: number) => (c > 0 ? "+" : "") + euros(c);
const cleOrigine = (o: Origine) => cleCorrection({ exerciceId: o.ex.id, ecritureId: o.e.id });

const origines = (d: Dossier, exerciceId: string, l: Ecriture[]): Origine[] => [...new Map(l.flatMap((e) => remonter(d, exerciceId, e) ?? []).map((o) => [cleOrigine(o), o])).values()];
/** Écritures du poste chez le syndic, plus celles que les corrections y ont fait entrer. */
function lignesDuPoste(d: Dossier, corrige: Dossier, exerciceId: string, compte: string): Origine[] {
  const de = (x: Dossier) => toutAnalyser(x).bilans.find((b) => b.ctx.ex.id === exerciceId)?.postes.find((p) => p.compte === compte)?.ecritures ?? [];
  return origines(d, exerciceId, [...de(d), ...de(corrige)]).sort((x, y) => (x.e.date < y.e.date ? -1 : x.e.date > y.e.date ? 1 : 0));
}

export function PageComparaison({ dossier, modifierDossier, aller, ouvrir }: Props) {
  const tri = useMemo(() => [...dossier.exercices].sort((x, y) => (x.debut < y.debut ? -1 : 1)), [dossier.exercices]);
  // Au départ : les cinq derniers exercices qui ont des comptes.
  const [ids, setIds] = useState(() => tri.filter((e) => e.ecritures.length).slice(-5).map((e) => e.id));
  const [vue, setVue] = useState<Vue>("ecarts"), [fiche, setFiche] = useState<Fiche | null>(null), [edition, setEdition] = useState<Origine | null>(null), [lecture, setLecture] = useState<Rectifiee | null>(null);
  const c = useMemo(() => comparerPlusieurs(dossier, ids, nomExercice), [dossier, ids]), corrige = appliquer(dossier);
  const propositions = useMemo(() => proposer(dossier, toutAnalyser(corrige).bilans.filter((b) => ids.includes(b.ctx.ex.id)), nomExercice, aujourdhui()), [dossier, corrige, ids]);
  const corrections = (dossier.corrections ?? []).filter((x) => x.nature !== "ignorer"), haut = useRef<HTMLDivElement>(null);
  useEffect(() => { if (fiche) haut.current?.scrollIntoView({ block: "center" }); }, [fiche]);
  if (tri.filter((e) => e.ecritures.length).length < 2) return <div className="carte"><Rien titre="Il faut au moins deux exercices avec des comptes lus"><p>Déposez les comptes des années précédentes : chaque exercice est créé tout seul.</p>{tri.filter((e) => !e.ecritures.length && (dossier.pieces ?? []).some((p) => p.exerciceId === e.id)).map((e) => <p key={e.id} className="doux">{nomExercice(e)} : {pluriel((dossier.pieces ?? []).filter((p) => p.exerciceId === e.id).length, "document rangé", "documents rangés")}, mais aucune ligne de comptes n'a été lue. Rouvrez le document dans « Documents » et importez son état des dépenses (bouton « Importer » de la fenêtre de vérification).</p>)}<button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;

  const enregistrer = (l: Correction[], texte: string) => modifierDossier((d) => corriger(d, l), texte);
  const oter = (x: Correction) => modifierDossier((d) => retirer(d, x), "Correction retirée.");
  const relire = ({ ex, l }: Rectifiee) => ({
    rectifier: (x: Parameters<typeof rectifier>[3]) => { modifierDossier((d) => rectifier(d, ex.id, l.id, x), "Lecture rectifiée dans toute l'application."); setEdition(null); setLecture(null); },
    retablir: () => { modifierDossier((d) => retablir(d, ex.id, l.id), "Lecture d'origine rétablie."); setEdition(null); setLecture(null); },
  });
  const lues = rectifiees(dossier);
  const dialogue = lecture ? <DialogueLecture key={lecture.l.id} l={lecture.l} fermer={() => setLecture(null)} {...relire(lecture)} /> : edition && <Corriger {...relire({ ex: edition.ex, l: edition.e })} key={cleOrigine(edition)} o={edition} exercices={tri} fermer={() => setEdition(null)} enregistrer={(x) => { enregistrer([x], "Correction enregistrée."); setEdition(null); }} oter={(x) => { oter(x); setEdition(null); }} />;

  const e = fiche && "ecart" in fiche ? c.ecarts.find((k) => k.cle === fiche.ecart) : undefined, p = fiche && "poste" in fiche ? c.postes.find((x) => x.compte === fiche.poste) : undefined;
  if (e || p) {
    const cotes: Cote[] = p ? c.exercices.map((x, i) => ({ x, l: lignesDuPoste(dossier, corrige, x.id, p.compte), k: p.cases[i] })) : e!.a.length || e!.b.length ? [{ x: e!.de, l: origines(dossier, e!.de.id, e!.a) }, { x: e!.vers, l: origines(dossier, e!.vers.id, e!.b) }] : [];
    return <>
      <div ref={haut}><button className="btn" onClick={() => setFiche(null)}><Icone c={G.gauche} />Retour à la comparaison</button></div>
      <section className="carte detail">
        <div>{e && <div className="haut"><Badge g={e.gravite} /><span className="doux">{nomCourt(e.de)} et {nomCourt(e.vers)}</span></div>}<h2>{e ? e.titre : `${p!.compte} ${p!.nom}`}</h2></div>
        {e && <p className="copiable">{e.detail}</p>}
        {e && <div className="encadre"><h3>À faire</h3><p className="copiable">{e.action}</p></div>}
        {cotes.map(({ x, l, k }) => <div key={x.id}>
          <div className="titre-carte"><h3>{nomExercice(x)}</h3>{k && <span className="num"><b>{euros(k.montant)}</b>{k.montant !== k.syndic && <span className="doux petit"> au lieu de {euros(k.syndic)}</span>}</span>}</div>
          {l.length ? <TableCorrigeable d={dossier} l={l} ici={x} modifier={setEdition} /> : <p className="doux">Aucune écriture.</p>}</div>)}
      </section>{dialogue}</>;
  }

  const basculer = (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const choix = <section className="carte"><div className="titre-carte"><h2>Exercices à comparer</h2>{tri.some((x) => !ids.includes(x.id)) && <button className="lien" onClick={() => setIds(tri.map((x) => x.id))}>Tous</button>}</div>
    <div className="exercices">{tri.map((x) => <label key={x.id}><input type="checkbox" checked={ids.includes(x.id)} onChange={() => basculer(x.id)} />{nomExercice(x)}</label>)}</div>
    {c.vides.length > 0 && <p className="note-texte" style={{ marginTop: 10 }}>Laissés de côté, faute de comptes importés : {c.vides.map(nomCourt).join(", ")}.</p>}
    {c.avertissements.map((t) => <p key={t} className="note-texte" style={{ marginTop: 10 }}>{t}</p>)}
    {c.exercices.length > 1 && <div className="parts" style={{ marginTop: 18 }}>{c.exercices.map((x, i) => { const t = c.total[i]; return <div key={x.id}><span className="chiffre num">{euros(t.montant)}</span><span className="petit doux">charges {nomCourt(x)}{t.evolution === null ? "" : ` (${ecart(t.evolution)})`}</span>{t.montant !== t.syndic && <div className="petit">Syndic : {euros(t.syndic)}</div>}</div>; })}</div>}
  </section>;
  if (c.exercices.length < 2) return <>{choix}<div className="carte"><Rien titre="Cochez au moins deux exercices"><p>Choisissez des exercices dont les comptes sont importés.</p></Rien></div></>;

  const nombre = (x: Exercice, n: number | null, code: string) => n === null ? <span className="doux">Non vérifié</span> : n ? <button className="lien fort" aria-label={`${pluriel(n, "anomalie")}, ${nomExercice(x)}`} onClick={() => ouvrir(x.id, { code })}>{n}</button> : "0";
  const origine = (k: CasePoste) => k.montant !== k.syndic && <div className="petit doux">Syndic : {eurosRonds(k.syndic)}</div>;
  const montant = (k: CasePoste) => <>{eurosRonds(k.montant)}{origine(k)}{(k.evolution !== null || k.anormal) && <div className="petit"><span className={k.anormal ? "hausse" : "doux"}>{k.evolution === null ? "Nouveau" : ecart(k.evolution)}{k.anormal ? " ▲" : ""}</span></div>}</>;
  return <>{choix}
    <div className="filtres"><Choix<Vue> nom="Contenu" options={[["ecarts", `Écarts (${c.ecarts.length})`], ["postes", `Postes de charges (${c.postes.length})`], ["controles", `Anomalies répétées ou nouvelles (${c.controles.length})`], ["corrections", `Corrections (${corrections.length})`]]} valeur={vue} changer={setVue} />
      {vue !== "corrections" && propositions.length > 0 && <button className="lien" onClick={() => setVue("corrections")}>{pluriel(propositions.length, "correction proposée", "corrections proposées")}</button>}</div>
    {vue === "ecarts" && <section className="carte">{c.ecarts.length ? <ul className="lignes">{c.ecarts.map((k) => <li key={k.cle}><button className="rang" onClick={() => setFiche({ ecart: k.cle })}><i className={`puce ${k.gravite}`} /><span className="qui"><span className="fort">{k.titre}</span><br /><span className="doux petit">{k.detail}</span></span><span className="doux petit num">{nomCourt(k.de)} et {nomCourt(k.vers)}</span><Badge g={k.gravite} /><Icone c={G.droite} /></button></li>)}</ul>
      : <Rien titre="Aucun écart anormal"><p>Les dépenses de ces exercices sont comparables.</p></Rien>}</section>}
    {vue === "postes" && <><div className="carte cadre"><table>
      <thead><tr><th>Poste</th>{c.exercices.map((x) => <th key={x.id} className="d">{nomCourt(x)}</th>)}<th className="d">Sur la période</th></tr></thead>
      <tbody>{c.postes.map((x) => <tr key={x.compte} className="clic" onClick={() => setFiche({ poste: x.compte })}><td><button className="lien fort">{x.compte} {x.nom}</button>{!x.courante && <div className="petit doux">Hors charges courantes</div>}</td>{x.cases.map((k, i) => <td key={i} className="d">{montant(k)}</td>)}<td className="d">{x.totale === null ? "" : ecart(x.totale)}</td></tr>)}</tbody>
      <tfoot><tr><td>Total</td>{c.total.map((k, i) => <td key={i} className="d">{eurosRonds(k.montant)}{origine(k)}</td>)}<td /></tr></tfoot>
    </table></div><p className="note-texte">Cliquez sur un poste pour voir ses écritures et les corriger. ▲ : hausse supérieure à la tolérance réglée. Les évolutions sont calculées à durée égale.</p></>}
    {vue === "controles" && <>
      <p className="note-texte">Nombre d'anomalies trouvées par chaque contrôle dans les comptes du syndic, y compris celles que vous avez classées. Cliquez sur un nombre pour les voir.</p>
      <div className="carte cadre">{c.controles.length ? <table>
        <thead><tr><th>Contrôle</th><th>Domaine</th>{c.exercices.map((x) => <th key={x.id} className="d">{nomCourt(x)}</th>)}<th>Résultat</th></tr></thead>
        <tbody>{c.controles.map((k) => <tr key={k.code}><td>{k.nom}</td><td className="doux">{FAMILLES.find(([f]) => f === k.famille)![1]}</td>{c.exercices.map((x, i) => <td key={x.id} className="d">{nombre(x, k.nombres[i], k.code)}</td>)}<td><span className={`badge ${ETATS[k.etat][1]}`}>{ETATS[k.etat][0]}</span></td></tr>)}</tbody>
      </table> : <Rien titre="Aucune anomalie dans ces exercices" />}</div></>}
    {vue === "corrections" && <>
      <p className="note-texte">Une correction change les montants comparés ici. Elle ne modifie pas les comptes du syndic : les anomalies, l'indice et les courriers restent fondés sur ses chiffres. Le rapport et le classeur Excel listent vos corrections. Seule une erreur de lecture d'un document est rectifiée partout.</p>
      {propositions.length > 0 && <section className="carte"><div className="titre-carte"><h2>Proposées</h2>{propositions.length > 1 && <button className="btn" onClick={() => enregistrer(propositions.flatMap((x) => x.corrections), `${propositions.length} corrections appliquées.`)}>Tout appliquer</button>}</div>
        <ul className="lignes">{propositions.map((x) => <li key={x.cle}><div className="rang"><span className="qui"><span className="fort">{x.titre}</span><br /><span className="doux petit">{x.detail}</span></span><button className="btn" onClick={() => enregistrer(x.corrections, "Correction appliquée.")}>Appliquer</button><button className="lien" onClick={() => enregistrer(x.corrections.map(({ exerciceId, ecritureId, le }) => ({ exerciceId, ecritureId, le, nature: "ignorer", motif: "" })), "Proposition écartée.")}>Écarter</button></div></li>)}</ul></section>}
      <section className="carte"><h2>Vos corrections</h2>{corrections.length ? <ul className="lignes">{corrections.map((x) => { const o = origineDe(dossier, x); return <li key={cleCorrection(x)}><div className="rang">
        {o ? <><span className="qui"><span className="fort">{o.e.tiers || o.e.libelle}, {euros(o.e.debit - o.e.credit)}</span> <span className="doux petit">{nomExercice(o.ex)}, {date(o.e.date)}{o.e.piece && `, pièce ${o.e.piece}`}</span><br />{decrire(dossier, o, nomExercice)}{x.motif && <span className="doux">. {x.motif}</span>}</span><button className="lien" onClick={() => setEdition(o)}>Modifier</button></>
          : <span className="qui">Correction sans effet<br /><span className="doux petit">L'écriture ou l'exercice n'existe plus.{x.motif && ` Motif : ${x.motif}`}</span></span>}
        <button className="lien" onClick={() => oter(x)}>Retirer</button></div></li>; })}</ul> : <p className="doux">Aucune. Ouvrez un écart ou un poste, puis cliquez sur « Corriger » en face d'une écriture.</p>}</section>
      {lues.length > 0 && <section className="carte"><h2>Erreurs de lecture rectifiées</h2><ul className="lignes">{lues.map((x) => <li key={x.ex.id + x.l.id}><div className="rang"><span className="qui"><span className="fort">{x.l.libelle}, {euros(estMouvement(x.l) ? x.l.montant : x.l.debit - x.l.credit)}</span> <span className="doux petit">{nomExercice(x.ex)}, {date(x.l.date)}, {estMouvement(x.l) ? "relevé de banque" : `compte ${x.l.compte}`}</span><br /><span className="doux">Lu à l'origine : {direLu(x.l)}</span></span><button className="lien" onClick={() => setLecture(x)}>Modifier</button><button className="lien" onClick={relire(x).retablir}>Rétablir</button></div></li>)}</ul></section>}
      {c.total.some((k) => k.montant !== k.syndic) && <div className="carte cadre"><table><thead><tr><th>Charges</th><th className="d">Comptes du syndic</th><th className="d">Après correction</th><th className="d">Écart</th></tr></thead>
        <tbody>{c.exercices.map((x, i) => <tr key={x.id}><td className="fort">{nomExercice(x)}</td><td className="d">{euros(c.total[i].syndic)}</td><td className="d">{euros(c.total[i].montant)}</td><td className="d">{signe(c.total[i].montant - c.total[i].syndic)}</td></tr>)}</tbody></table></div>}</>}
    {dialogue}
  </>;
}

const MAX = 300;
function TableCorrigeable({ d, l, ici, modifier }: { d: Dossier; l: Origine[]; ici: Exercice; modifier: (o: Origine) => void }) {
  return <div className="preuves"><table className="copiable">
    <thead><tr><th>Date</th><th>Compte</th><th>Pièce</th><th>Libellé</th><th className="d">Montant</th><th /></tr></thead>
    <tbody>{l.slice(0, MAX).map((o) => { const { e } = o, c = o.c && o.c.nature !== "ignorer" ? o.c : undefined, net = e.debit - e.credit; return <tr key={cleOrigine(o)}><td className="num">{date(e.date)}</td><td className="num">{e.compte}</td><td>{e.piece}</td>
      <td>{e.libelle}{e.tiers && <div className="doux petit">{e.tiers}</div>}<Lu l={e} />{c && <div><span className="badge attention">{o.ex.id !== ici.id ? `Venue de : ${nomExercice(o.ex)}` : decrire(d, o, nomExercice)}</span></div>}</td>
      <td className="d">{c?.nature === "annuler" ? <s>{euros(net)}</s> : c?.montant !== undefined ? <><s className="doux">{euros(net)}</s> {euros(c.montant)}</> : euros(net)}</td>
      <td className="d">{estCharge(e.compte) && <button className="lien" onClick={() => modifier(o)}>{c ? "Modifier" : "Corriger"}</button>}</td></tr>; })}</tbody>
  </table>{l.length > MAX && <p className="doux petit">Les {MAX} premières lignes sur {l.length}.</p>}</div>;
}

function Corriger({ o, exercices, fermer, enregistrer, oter, rectifier: relire, retablir: revenir }: { rectifier: (x: Parameters<typeof rectifier>[3]) => void; retablir: () => void; o: Origine; exercices: Exercice[]; fermer: () => void; enregistrer: (c: Correction) => void; oter: (c: Correction) => void }) {
  const { ex, e } = o, c = o.c && o.c.nature !== "ignorer" ? o.c : undefined, net = e.debit - e.credit;
  const [nature, setNature] = useState<"annuler" | "modifier" | "lecture">(c?.nature === "annuler" ? "annuler" : "modifier"), [vers, setVers] = useState(c?.vers ?? ex.id), [compte, setCompte] = useState(c?.compte ?? e.compte);
  const [montant, setMontant] = useState(((c?.montant ?? net) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 })), [motif, setMotif] = useState(c?.motif ?? "");
  const n = normaliserCompte(compte), m = lireMontant(montant), compteFaux = n !== e.compte && (!estCharge(n) || !posteDe(n)), inchange = vers === ex.id && n === e.compte && m === net;
  const valider = () => nature !== "lecture" && enregistrer({ exerciceId: ex.id, ecritureId: e.id, nature, motif: motif.trim(), le: aujourdhui(), ...(nature === "modifier" && { ...(vers !== ex.id && { vers }), ...(n !== e.compte && { compte: n }), ...(m !== null && m !== net && { montant: m }) }) });
  return <Dialogue titre="Corriger une écriture" fermer={fermer}><div className="pile">
    <p className="copiable"><span className="fort">{e.tiers || e.libelle}, {euros(net)}</span><br /><span className="doux">{[nomExercice(ex), date(e.date), e.piece && `pièce ${e.piece}`, e.tiers && e.libelle].filter(Boolean).join(", ")}</span></p>
    <div><Choix nom="Correction" options={[["modifier", "Modifier"], ["annuler", "Ne plus la compter"], ["lecture", "Erreur de lecture du document"]]} valeur={nature} changer={setNature} /></div>
    {nature === "lecture" ? <FormLecture l={e} fermer={fermer} rectifier={relire} retablir={revenir} /> : <form onSubmit={(x) => { x.preventDefault(); valider(); }}>
    {nature === "modifier" ? <div className="grille-champs">
      <label className="champ large"><span>Exercice concerné</span><select value={vers} onChange={(x) => setVers(x.target.value)}>{exercices.map((x) => <option key={x.id} value={x.id}>{nomExercice(x)}</option>)}</select></label>
      <label className="champ"><span>Compte de charges</span><input inputMode="numeric" value={compte} aria-invalid={compteFaux} onChange={(x) => setCompte(x.target.value)} /><small className={compteFaux ? "negatif" : ""}>{compteFaux ? "Écrivez un compte de charges, par exemple 615." : compteOfficiel(n) ? nomCompte(n) : "Compte hors nomenclature"}</small></label>
      <label className="champ montant"><span>Montant</span><input inputMode="decimal" value={montant} aria-invalid={m === null} onChange={(x) => setMontant(x.target.value)} />{m === null && <small className="negatif">Écrivez un montant, par exemple 1 250,00.</small>}</label>
    </div> : <p className="note-texte">L'écriture ne comptera plus dans la comparaison : double, erreur, dépense d'un autre immeuble.</p>}
    <label className="champ"><span>Motif</span><input value={motif} placeholder="Facture de l'année précédente, erreur de compte…" onChange={(x) => setMotif(x.target.value)} /></label>
    <footer>{c && <button type="button" className="btn danger" onClick={() => oter(c)}>Retirer</button>}<span className="pousse" /><button type="button" className="btn" onClick={fermer}>Fermer</button><button className="btn principal" disabled={nature === "modifier" && (compteFaux || m === null || inchange)}>Enregistrer</button></footer>
  </form>}</div></Dialogue>;
}
