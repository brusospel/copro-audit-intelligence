// L'accueil : l'immeuble, l'avancement de l'audit et les chiffres clés.
import { toutAnalyser, nomCourt } from "./analyses.ts";
import { ouvertes, SUSPECTES, type Commun, type Page } from "./commun.ts";
import { aTraiter } from "./controles.ts";
import { ecart, euros, eurosRonds, pluriel, pourcent } from "./format.ts";
import { Anneau, Colonnes } from "./Graphes.tsx";
import { verdict, type Indice } from "./indice.ts";
import { estCourante } from "./plan.ts";
import { recettesDe } from "./pluriannuel.ts";
import { estDouble } from "./pointage.ts";
import { Ciel, Immeuble, meteo } from "./Scene.tsx";
import { Constats, G, Icone } from "./ui.tsx";

const ETAPES: [string, string, Page][] = [["Importer", "Les documents du syndic", "documents"], ["Contrôler", "Compléter les vérifications", "controles"], ["Examiner", "Regarder les points importants", "anomalies"], ["Demander", "Écrire au syndic", "rapport"], ["Conclure", "Imprimer le rapport", "rapport"]];
/** Étape en cours, de 0 à 4 : la première qui n'est pas finie. */
export function etapeDe({ b, ex }: Pick<Commun, "b" | "ex">, i: Indice): number {
  if (!ex.ecritures.length || !ex.mouvements.length) return 0;
  if (i.couverture < 0.75) return 1;
  const graves = b.constats.filter((k) => k.gravite === "critique" || k.gravite === "majeure");
  if (graves.some((k) => !ex.suivis[k.id])) return 2;
  return graves.some((k) => aTraiter(ex, k) && !ex.suivis[k.id]?.demandeLe) ? 3 : 4;
}

export function PageAccueil({ b, ex, dossier, aller, i, ouvrirExercice }: Commun & { i: Indice; ouvrirExercice: (id: string) => void }) {
  const l = ouvertes(ex, b.constats), graves = l.filter((k) => k.gravite === "critique" || k.gravite === "majeure"), [ciel, temps] = meteo(i.note), etape = etapeDe({ b, ex }, i), vide = !ex.ecritures.length && !ex.mouvements.length;
  const depenses = b.postes.reduce((s, p) => s + p.realise, 0), courantes = b.ctx.charges.filter((e) => estCourante(e.compte)).reduce((s, e) => s + e.debit - e.credit, 0), recettes = recettesDe(b);
  const r = b.ctx.rapprochement, exacts = r ? ex.mouvements.filter((m) => r.parBanque.has(m.id) && !r.parBanque.get(m.id)!.ecart).length / Math.max(1, ex.mouvements.length) : null, doubles = l.filter(estDouble).length, suspectes = l.filter((k) => SUSPECTES.has(k.code)).length;
  const manques = [...new Set(b.controles.filter((c) => c.etat === "impossible" && c.controle.famille !== "gouvernance" && !c.manque.startsWith("Remplacé")).map((c) => c.manque))], questions = b.controles.filter((c) => c.etat === "impossible" && c.controle.famille === "gouvernance").length;
  const annees = dossier.exercices.length > 1 ? toutAnalyser(dossier).bilans.filter((x) => x.postes.some((p) => p.realise)).slice(-10) : [];
  const tuile = (nom: string, valeur: string, sous: string, page: Page, cible = {}) => <button className="tuile" onClick={() => aller(page, cible)}><span className="doux">{nom}</span><span className="chiffre num">{valeur}</span><span className="petit doux">{sous}</span></button>;
  return <>
    <section className={`scene ${ciel}`}>
      <Ciel note={i.note} />
      <div className="panneau">
        <div className="note"><Anneau note={i.note} taille={112} /><div><span className="doux">{temps}</span><h1>{i.note === null ? "Pas encore de note" : verdict(i.note)}</h1></div></div>
        <p>{vide ? "L'immeuble attend ses documents. Déposez le grand livre et les relevés de banque : les fenêtres s'allumeront là où il faut regarder."
          : graves.length ? <><b>{pluriel(graves.length, "point important", "points importants")}</b> et <b className="num">{eurosRonds(b.enjeu)}</b> à faire justifier par le syndic.</> : l.length ? "Rien de grave. Quelques points restent à vérifier." : "Aucune anomalie dans les documents importés."}</p>
        <div className="actions">{vide ? <button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button> : <button className="btn principal" onClick={() => aller("anomalies", { constat: b.constats[0]?.id })} disabled={!b.constats.length}><Icone c={G.loupe} />Mener l'enquête</button>}
          <button className="btn" onClick={() => aller("indice")}>Comprendre la note</button></div>
      </div>
      <Immeuble b={b} etape={etape} etapes={ETAPES.map(([n]) => n)} ouvrirPoste={(p) => aller("postes", { poste: p.compte })} ouvrirFamille={(f) => aller(f === "gouvernance" ? "controles" : f === "coproprietaires" ? "coproprietaires" : f === "banque" ? "banque" : "anomalies", { famille: f })} />
    </section>
    <div className="parcours" role="list" aria-label="Avancement de l'audit">{ETAPES.map(([nom, sous, page], k) => <button role="listitem" key={nom} className={`etape ${k < etape ? "faite" : k === etape ? "encours" : ""}`} aria-current={k === etape ? "step" : undefined} onClick={() => aller(page)}><b>{k < etape ? <Icone c={G.coche} /> : k + 1}</b><span><span className="fort">{nom}</span><br /><span className="petit doux">{sous}</span></span></button>)}</div>
    {!vide && <>
      <div className="tuiles">
        {tuile("Dépenses", eurosRonds(depenses), recettes ? `pour ${eurosRonds(recettes)} de recettes` : "recettes non connues", "postes")}
        {tuile("Écart au budget", b.ctx.budgetCourant ? `${courantes > b.ctx.budgetCourant ? "+" : ""}${eurosRonds(courantes - b.ctx.budgetCourant)}` : "–", b.ctx.budgetCourant ? `${ecart(courantes / b.ctx.budgetCourant - 1)} sur les charges courantes` : "budget non importé", "postes")}
        {tuile("Anomalies", String(l.length), `pour ${euros(b.enjeu)}`, "anomalies")}
        {tuile("Banque rapprochée", exacts === null ? "–" : pourcent(Math.floor(exacts * 100) / 100), exacts === null ? "relevés non importés" : `${ex.valides.length} sur ${ex.mouvements.length} validés par vous`, "banque")}
        {tuile("Doublons potentiels", String(doubles), doubles ? "factures comptées ou payées deux fois" : "aucun repéré", "anomalies", { groupe: "doubles" })}
        {tuile("Factures à examiner", String(suspectes), suspectes ? "signes inhabituels" : "aucun signe inhabituel", "anomalies", { groupe: "suspectes" })}
        {tuile("Documents", String(dossier.pieces?.filter((p) => p.exerciceId === ex.id).length ?? 0), "dans cet exercice", "documents")}
        {tuile("Exercices", String(dossier.exercices.length), "dans ce dossier", "annees")}
      </div>
      <div className="colonnes">
        <section className="carte"><div className="titre-carte"><h2>À regarder d'abord</h2><button className="lien" onClick={() => aller("anomalies")}>Toutes les anomalies</button></div>
          {graves.length ? <Constats l={graves.slice(0, 6)} ouvrir={(k) => aller("anomalies", { constat: k.id })} /> : <p className="doux">Aucun point important.</p>}</section>
        <div className="pile">
          {annees.length > 1 && <section className="carte"><div className="titre-carte"><h2>Dépenses par exercice</h2><button className="lien" onClick={() => aller("annees")}>Comparer</button></div>
            <Colonnes titre="Dépenses par exercice" l={annees.map((x) => ({ nom: nomCourt(x.ctx.ex), valeur: x.postes.reduce((s, p) => s + p.realise, 0), clic: () => ouvrirExercice(x.ctx.ex.id) }))} /></section>}
          {(manques.length > 0 || questions > 0) && <section className="carte"><h2>Pour compléter l'audit</h2><ul className="lignes">
            {questions > 0 && <li><button className="rang" onClick={() => aller("controles")}><span className="etat neutre"><Icone c={G.question} /></span><span className="qui">Répondez à {pluriel(questions, "question")} sur les obligations du syndic.</span><Icone c={G.droite} /></button></li>}
            {manques.slice(0, 5).map((m) => <li key={m}><button className="rang" onClick={() => aller(/page Réglages/.test(m) ? "reglages" : "documents")}><span className="etat neutre"><Icone c={G.document} /></span><span className="qui">{m}</span><Icone c={G.droite} /></button></li>)}</ul></section>}
        </div>
      </div></>}
  </>;
}
