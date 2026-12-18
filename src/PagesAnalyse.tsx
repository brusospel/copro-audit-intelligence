// Fournisseurs, comparaison des années, indice du syndic et avis des habitants.
import { useContext, useMemo, useState } from "react";
import { satisfaction, QUESTIONS_AVIS } from "./avis.ts";
import { nomCourt, nomExercice, toutAnalyser } from "./analyses.ts";
import { initiales, type Cible, type Commun } from "./commun.ts";
import { aTraiter } from "./controles.ts";
import { aujourdhui, date, ecart, euros, eurosRonds, pluriel, pourcent, sansAccent } from "./format.ts";
import { hausse, hausseForte, type Fiche } from "./fournisseurs.ts";
import { Anneau, Colonnes } from "./Graphes.tsx";
import { DELAI_REPONSE, niveau, verdict, type Indice } from "./indice.ts";
import type { Dossier } from "./modele.ts";
import * as natif from "./natif.ts";
import { PageComparaison } from "./PageComparaison.tsx";
import { Justificatif } from "./PagesComptes.tsx";
import { ecrireIban, ecrireSiret, memeFournisseur } from "./pieces.ts";
import { nomCompte } from "./plan.ts";
import { pluriannuel, type LignePoste } from "./pluriannuel.ts";
import { Choix, Constats, G, Icone, Liste, Recherche, Rien, Tableau, Voir } from "./ui.tsx";

const RISQUES = { ok: "Faible", attention: "Moyen", alerte: "Élevé" };

/* ======================================================= Fournisseurs */
export function PageFournisseurs({ b, ex, dossier, aller, cible, ouvrirExercice }: Commun & { cible: Cible; ouvrirExercice: (id: string, c: Cible) => void }) {
  const { fiches: l } = toutAnalyser(dossier), [q, setQ] = useState(""), [risque, setRisque] = useState("");
  const [choix, setChoix] = useState(() => (cible.fournisseur ? (l.find((f) => f.nom === cible.fournisseur) ?? l.find((f) => memeFournisseur(f.nom, cible.fournisseur!)))?.cle ?? "" : "")), f = l.find((x) => x.cle === choix);
  if (!l.length) return <div className="carte"><Rien titre="Aucun fournisseur"><p>Importez le grand livre ou le relevé des dépenses.</p><button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;
  if (f) return <FicheFournisseur {...{ f, b, ex, dossier, ouvrirExercice }} fermer={() => setChoix("")} />;
  const t = sansAccent(q), vus = l.filter((x) => sansAccent(`${x.nom} ${x.sirets.join(" ")}`).includes(t) && (!risque || x.risque === risque));
  return <><div className="filtres"><Recherche valeur={q} changer={setQ} texte="Nom ou SIRET" /><Liste nom="Risque" valeur={risque} changer={setRisque} options={[["", "Tous les risques"], ["alerte", "Risque élevé"], ["attention", "Risque moyen"], ["ok", "Risque faible"]]} /><span className="pousse" /><span className="doux">Tous les exercices réunis</span></div>
    <Tableau lignes={vus} cle={(x) => x.cle} clic={(x) => setChoix(x.cle)} vide="Aucun fournisseur ne correspond." colonnes={[
      { nom: "Fournisseur", val: (x) => x.nom, rendu: (x) => <div className="avec-avatar"><span className="avatar petit-avatar">{initiales(x.nom)}</span><span><span className="fort">{x.nom}</span>{x.syndic && <> <span className="badge neutre">Syndic</span></>}<div className="doux petit">{x.postes.slice(0, 2).map(nomCompte).join(", ")}</div></span></div> },
      { nom: "Factures", d: true, val: (x) => x.nombre }, { nom: "Total", d: true, val: (x) => x.total, rendu: (x) => euros(x.total) }, { nom: "Exercices", d: true, val: (x) => x.annees.length }, { nom: "Évolution du prix", d: true, val: (x) => hausse(x), rendu: (x) => { const h = hausse(x); return h === null ? "" : <span className={hausseForte(x) ? "hausse" : ""}>{ecart(h)}</span>; } },
      { nom: "Contrat", val: (x) => x.contrats.length, rendu: (x) => (x.contrats.length ? "Déposé" : <span className="doux">Absent</span>) }, { nom: "Anomalies", d: true, val: (x) => x.constats.length }, { nom: "Risque", val: (x) => ["ok", "attention", "alerte"].indexOf(x.risque), rendu: (x) => <span className={`badge ${x.risque}`}>{RISQUES[x.risque]}</span> }]} /></>;
}
function FicheFournisseur({ f, b, ex, dossier, fermer, ouvrirExercice }: { f: Fiche; b: Commun["b"]; ex: Commun["ex"]; dossier: Dossier; fermer: () => void; ouvrirExercice: (id: string, c: Cible) => void }) {
  const voir = useContext(Voir), bilans = toutAnalyser(dossier).bilans, h = hausse(f), factures = f.annees.flatMap((a) => a.factures.map((x) => ({ x, a, bilan: bilans.find((y) => y.ctx.ex === a.ex) ?? b }))).sort((p, q) => (p.x.date < q.x.date ? 1 : -1));
  return <>
    <div><button className="btn" onClick={fermer}><Icone c={G.gauche} />Tous les fournisseurs</button></div>
    <section className="carte detail"><div className="avec-avatar"><span className="avatar">{initiales(f.nom)}</span><div><h2>{f.nom}</h2><div className="haut"><span className={`badge ${f.risque}`}>Risque {RISQUES[f.risque].toLowerCase()}</span><span className="doux">{f.postes.map(nomCompte).join(", ")}</span></div></div></div>
      <div className="parts"><div><span className="chiffre num">{euros(f.total)}</span><span className="petit doux">en tout</span></div><div><span className="chiffre num">{f.nombre}</span><span className="petit doux">{f.nombre > 1 ? "factures" : "facture"}</span></div>{h !== null && <div><span className="chiffre num">{ecart(h)}</span><span className="petit doux">sur le prix habituel depuis {nomCourt(f.annees[0].ex)}</span></div>}</div>
      <div className="colonnes"><div className="encadre"><h3>Identité</h3>{f.sirets.length ? f.sirets.map((s) => <p key={s} className="copiable">SIRET {ecrireSiret(s)} <button className="lien" title="Ouvre le site officiel de l'administration avec ce numéro" onClick={() => void natif.ouvrirSite(`https://annuaire-entreprises.data.gouv.fr/etablissement/${s}`)}>Vérifier en ligne</button></p>) : <p className="doux">Aucun SIRET lu sur ses factures.</p>}</div>
        <div className="encadre"><h3>Coordonnées bancaires</h3>{f.ibans.length ? f.ibans.map((i) => <p key={i.iban}><span className="copiable num">{ecrireIban(i.iban)}</span> <button className="lien" onClick={() => voir(i.piece.id)}>Voir la facture</button></p>) : <p className="doux">Aucun IBAN lu sur ses factures.</p>}</div></div>
      <div><h3>Contrats</h3>{f.contrats.length ? <div className="vignettes">{f.contrats.map((p) => <button key={p.id} className="ref" onClick={() => voir(p.id)}><Icone c={G.document} />{p.nom}</button>)}</div> : <p className="doux">Aucun contrat déposé.</p>}</div></section>
    <div className="colonnes"><section className="carte"><h2>Payé par exercice</h2><Colonnes titre="Total par exercice" l={f.annees.map((a) => ({ nom: nomCourt(a.ex), valeur: a.total }))} /></section><section className="carte"><h2>Facture habituelle</h2><Colonnes titre="Montant habituel d'une facture" l={f.annees.map((a) => ({ nom: nomCourt(a.ex), valeur: a.habituel }))} /></section></div>
    {f.constats.length > 0 && <section className="carte"><h2>Anomalies</h2>{f.annees.map((a) => { const l = f.constats.filter((c) => c.ex === a.ex); return l.length ? <div key={a.ex.id}><h3 className="doux">{nomExercice(a.ex)}</h3><Constats l={l.map((c) => c.k)} ouvrir={(k) => ouvrirExercice(a.ex.id, { constat: k.id })} sombre={(k) => !aTraiter(a.ex, k)} /></div> : null; })}</section>}
    <h2>Historique des factures</h2>
    <Tableau lignes={factures} cle={({ x, a }) => a.ex.id + x.id} colonnes={[{ nom: "Date", val: ({ x }) => x.date, rendu: ({ x }) => date(x.date) }, { nom: "Pièce", val: ({ x }) => x.piece }, { nom: "Objet", val: ({ x }) => x.ecritures[0].libelle }, { nom: "Montant", d: true, val: ({ x }) => -x.montant, rendu: ({ x }) => euros(-x.montant) },
      { nom: "Payée le", val: ({ x, bilan }) => bilan.ctx.trace?.parEcriture.get(x.id)?.banque[0].date, rendu: ({ x, bilan }) => { const l = bilan.ctx.trace?.parEcriture.get(x.id); return l ? date(l.banque[0].date) : <span className="doux">{bilan.ctx.trace ? "Introuvable" : "Pas de relevé"}</span>; } }, { nom: "Facture", rendu: ({ x, bilan }) => <Justificatif b={bilan} f={x} /> }]} />
    {ex.id !== f.annees.at(-1)!.ex.id && !f.annees.some((a) => a.ex.id === ex.id) && <p className="doux">Ce fournisseur n'a pas de facture dans l'exercice ouvert.</p>}
  </>;
}

/* ======================================================= Années */
export function PageAnnees(c: Commun & { ouvrirExercice: (id: string, c: Cible) => void; comparer?: boolean }) {
  const { dossier, ex, aller, ouvrirExercice } = c, [vue, setVue] = useState<"toutes" | "comparer">(c.comparer ? "comparer" : "toutes"), [n, setN] = useState("5"), tout = toutAnalyser(dossier);
  const p = useMemo(() => pluriannuel(tout.bilans, tout.fiches, +n), [tout, n]);
  const choix = <div className="filtres"><Choix nom="Vue" options={[["toutes", "Plusieurs années"], ["comparer", "Comparer et corriger"]]} valeur={vue} changer={setVue} />{vue === "toutes" && <Choix nom="Nombre d'exercices" options={[["3", "3 ans"], ["5", "5 ans"], ["10", "10 ans"], ["0", "Tous"]]} valeur={n} changer={setN} />}</div>;
  if (vue === "comparer") return <>{!c.comparer && choix}<PageComparaison dossier={dossier} modifierDossier={c.modifierDossier} aller={aller} ouvrir={ouvrirExercice} /></>;
  if (p.exercices.length < 2) return <div className="carte"><Rien titre="Il faut au moins deux exercices"><p>Déposez les comptes des années précédentes : chaque exercice est créé tout seul.</p><button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;
  const liste = (titre: string, l: { cle: string; nom: string; sous: string; fiche?: Fiche; valeur?: string }[], vide: string) => <section className="carte"><h2>{titre}</h2>{l.length ? <ul className="lignes">{l.slice(0, 12).map((x) => <li key={x.cle}><button className="rang" disabled={!x.fiche} onClick={() => x.fiche && aller("fournisseurs", { fournisseur: x.fiche.nom })}><span className="qui"><span className="fort">{x.nom}</span><br /><span className="doux petit">{x.sous}</span></span><b className="num">{x.valeur}</b></button></li>)}</ul> : <p className="doux">{vide}</p>}</section>;
  return <>{choix}
    <section className="carte"><h2>Charges courantes</h2><Colonnes titre="Charges courantes par exercice" repere="budget voté" haut={230} large={1060} l={p.exercices.map((e, i) => ({ nom: nomCourt(e), valeur: p.courantes[i].montant ?? 0, repere: p.courantes[i].budget, alerte: p.courantes[i].anormal, clic: () => ouvrirExercice(e.id, {}) }))} /></section>
    <Tableau<LignePoste> lignes={p.postes} cle={(x) => x.compte} clic={(x) => aller("postes", { poste: x.compte })} colonnes={[{ nom: "Poste", val: (x) => x.compte, rendu: (x) => <><span className="fort">{x.nom}</span><div className="petit doux">{x.compte}{x.courante ? "" : ", hors charges courantes"}</div></>, pied: "Total" },
      ...p.exercices.map((e, i) => ({ nom: nomCourt(e), d: true, val: (x: LignePoste) => x.cases[i].montant, rendu: (x: LignePoste) => { const c = x.cases[i]; return <>{eurosRonds(c.montant ?? 0)}{c.evolution !== null && <div className="petit"><span className={c.anormal ? "hausse" : "doux"}>{ecart(c.evolution)}{c.anormal ? " ▲" : ""}</span></div>}{c.evolution === null && c.anormal && <div className="petit"><span className="hausse">Nouveau ▲</span></div>}</>; }, pied: eurosRonds(p.total[i].montant ?? 0) })),
      { nom: "Sur la période", d: true, val: (x) => x.totale, rendu: (x) => (x.totale === null ? "" : ecart(x.totale)) }]} />
    <p className="note-texte">▲ : hausse supérieure à la tolérance réglée pour l'exercice ({ex.parametres.toleranceAnnuelle} %). Les évolutions sont calculées à durée égale.</p>
    <div className="colonnes">
      {liste("Prix en hausse", p.hausses.map(({ f, taux }) => ({ cle: f.cle, nom: f.nom, sous: "Facture habituelle, du premier au dernier exercice", fiche: f, valeur: ecart(taux) })), "Aucune hausse de plus de 5 % par an.")}
      {liste("Dépenses exceptionnelles", p.exceptionnelles.map((x) => ({ cle: x.ex.id + x.compte, nom: nomCompte(x.compte), sous: nomExercice(x.ex), valeur: eurosRonds(x.montant) })), "Aucune.")}
      {liste("Nouveaux fournisseurs", p.arrives.map(({ ex: e, f }) => ({ cle: f.cle, nom: f.nom, sous: `Première facture : ${nomExercice(e).replace(/^E/, "e")}`, fiche: f, valeur: eurosRonds(f.total) })), "Aucun.")}
      {liste("Fournisseurs partis", p.partis.map(({ ex: e, f }) => ({ cle: f.cle, nom: f.nom, sous: `Dernière facture : ${nomExercice(e).replace(/^E/, "e")}`, fiche: f, valeur: eurosRonds(f.total) })), "Aucun.")}
    </div></>;
}

/* ======================================================= Indice */
const points = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
export function PageIndice({ b, ex, dossier, i, aller, relancer, retards }: Commun & { i: Indice; relancer: () => void; retards: number }) {
  if (!ex.ecritures.length) return <div className="carte"><Rien titre="La note attend les comptes du syndic"><p>Importez le grand livre ou le relevé des dépenses, puis les relevés de banque.</p><button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;
  const annees = toutAnalyser(dossier).annees, r = i.reponses, forts = i.domaines.filter((d) => d.note !== null && d.note >= 85), faibles = i.domaines.filter((d) => d.note !== null && d.note < 65), impossibles = [...new Set(b.controles.filter((c) => c.etat === "impossible" && !c.manque.startsWith("Remplacé")).map((c) => c.manque || c.controle.nom))];
  const resume = (titre: string, classe: string, l: string[], vide: string) => <section className="carte"><h2>{titre}</h2>{l.length ? <ul className="lignes">{l.slice(0, 8).map((x) => <li key={x}><div className="rang"><i className={`puce ${classe}`} /><span className="qui">{x}</span></div></li>)}</ul> : <p className="doux">{vide}</p>}</section>;
  return <>
    <section className="carte indice-haut"><Anneau note={i.note} taille={190} /><div><h2 style={{ fontSize: 26, lineHeight: "32px" }}>{i.note === null ? "Trop tôt pour noter" : `${verdict(i.note)}${i.provisoire ? ", à confirmer" : ""}`}</h2>
      <p>{i.note === null ? "Il faut les comptes du syndic et au moins 40 % des contrôles utiles." : i.potentiel! > i.note ? `La note monterait à ${i.potentiel} si le syndic justifiait tous les points encore ouverts. Demandez-lui ses explications avant de conclure.` : "Aucun point ouvert ne baisse la note."}</p>
      <p className="doux">{pourcent(i.couverture)} des contrôles utiles ont pu être faits. Un critère peu vérifié pèse moins dans la note.</p></div></section>
    <section className="carte"><h2>Les sept critères</h2><ul className="criteres">{i.domaines.map((d) => <li key={d.critere}><button className="critere" onClick={() => aller("anomalies", { critere: d.critere })}><span><span className="fort">{d.nom}</span><br /><span className="petit doux">{d.faits} sur {pluriel(d.total, "contrôle")}</span></span>
      <span className={`piste ${d.note === null ? "" : niveau(Math.round(d.note))}`}>{d.note !== null && <i style={{ width: `${Math.max(2, d.note)}%` }} />}</span><span className="num">{d.points === null ? <span className="doux">Non vérifié</span> : <><b>{points(d.points)}</b><span className="doux"> / {d.part}</span></>}</span></button></li>)}</ul></section>
    <div className="colonnes">{resume("Points forts", "ok", forts.map((d) => `${d.nom} : ${Math.round(d.note!)} % des points`), "Aucun critère n'atteint 85 % pour l'instant.")}{resume("Points faibles", "critique", faibles.map((d) => `${d.nom} : ${Math.round(d.note!)} % des points`), "Aucun critère sous 65 %.")}</div>
    <div className="colonnes">
      {i.freins.length > 0 && <section className="carte"><div className="titre-carte"><h2>Ce qui coûte le plus de points</h2></div><ul className="lignes">{i.freins.slice(0, 8).map(({ constat: k, points: p }) => <li key={k.id}><button className="rang" onClick={() => aller("anomalies", { constat: k.id })}><i className={`puce ${k.gravite}`} /><span className="qui">{k.titre}</span><b className="num">−{points(p)}</b><Icone c={G.droite} /></button></li>)}</ul></section>}
      <section className="carte"><h2>Réponses du syndic</h2>{r.demandes ? <><div className="parts"><div><span className="chiffre num">{r.recues}<span className="doux"> / {r.demandes}</span></span><span className="petit doux">réponses reçues</span></div><div><span className="chiffre num">{r.delai === null ? "–" : `${r.delai} j`}</span><span className="petit doux">délai moyen</span></div><div><span className={`chiffre num ${r.enRetard ? "negatif" : ""}`}>{r.enRetard}</span><span className="petit doux">sans réponse après {DELAI_REPONSE} jours</span></div></div>
        <div className="actions" style={{ marginTop: 16 }}><button className="btn" disabled={!retards} onClick={relancer}><Icone c={G.courrier} />Lettre de relance</button><button className="btn" onClick={() => aller("anomalies", { attente: true })}>Demandes en attente</button></div></> : <p className="doux">Aucune demande datée. Préparez le courrier page Rapport : l'application mesurera ensuite les délais de réponse.</p>}</section>
      {annees.length > 1 && <section className="carte"><h2>Évolution de l'indice</h2><ul className="criteres">{annees.map((a) => <li key={a.ex.id} className="critere"><span>{nomExercice(a.ex)}{a.indice.provisoire && <span className="doux petit"> à confirmer</span>}</span><span className={`piste ${niveau(a.indice.note!)}`}><i style={{ width: `${a.indice.note}%` }} /></span><b className="num">{a.indice.note}</b></li>)}</ul></section>}
      {resume("Reste à vérifier", "neutre", impossibles, "Tous les contrôles ont pu être faits.")}
    </div>
    <section className="carte"><h2>Comment la note est calculée</h2><div className="pile note-texte"><p>Chaque contrôle compte selon son importance : un paiement absent des comptes pèse plus qu'un libellé vague. Les points qui dépendent peu du syndic, comme les impayés, pèsent peu.</p><p>Une anomalie critique retire aussi 15 % au critère. Un même fait vu par plusieurs contrôles ne compte qu'une fois. Une anomalie justifiée ou corrigée ne compte plus.</p><p>Les poids sont ceux de l'application, pas une norme officielle. La note aide à poser des questions ; elle ne prouve pas une faute. L'avis des habitants se mesure à part.</p></div></section>
  </>;
}

/* ======================================================= Avis des habitants */
const HUMEURS = ["😡", "🙁", "😐", "🙂", "😄"], DIRE = ["Pas du tout d'accord", "Plutôt non", "Entre les deux", "Plutôt oui", "Tout à fait d'accord"];
export function PageAvis({ dossier, modifierDossier }: Commun) {
  const l = dossier.avis ?? [], s = satisfaction(l), [notes, setNotes] = useState<Record<string, number>>({}), [qui, setQui] = useState(""), [commentaire, setCommentaire] = useState("");
  const ajouter = () => { modifierDossier((d) => ({ ...d, avis: [...(d.avis ?? []), { id: crypto.randomUUID(), date: aujourdhui(), qui: qui.trim(), notes, commentaire: commentaire.trim() }] }), "Avis enregistré."); setNotes({}); setQui(""); setCommentaire(""); };
  const note5 = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  return <div className="colonnes">
    <section className="carte"><h2>Saisir une réponse</h2>{QUESTIONS_AVIS.map(([id, nom]) => <div className="question" key={id}><div className="fort">{nom}</div><div className="humeurs" role="radiogroup" aria-label={nom}>{HUMEURS.map((h, k) => <button key={h} role="radio" aria-checked={notes[id] === k + 1} aria-label={DIRE[k]} title={DIRE[k]} className={notes[id] === k + 1 ? "actif" : ""} onClick={() => setNotes({ ...notes, [id]: k + 1 })}>{h}</button>)}</div></div>)}
      <div className="pile" style={{ marginTop: 12 }}><label className="champ"><span>Lot ou nom (facultatif)</span><input value={qui} onChange={(e) => setQui(e.target.value)} /></label><label className="champ"><span>Commentaire</span><textarea value={commentaire} onChange={(e) => setCommentaire(e.target.value)} /></label><div><button className="btn principal" disabled={!Object.keys(notes).length} onClick={ajouter}>Enregistrer l'avis</button></div></div></section>
    <div className="pile"><section className="carte"><h2>Satisfaction des habitants</h2>{s.note === null ? <p className="doux">Aucun avis pour l'instant. Faites remplir l'enquête à quelques copropriétaires.</p> : <><div className="avec-avatar"><span style={{ fontSize: 50, lineHeight: 1 }}>{HUMEURS[Math.round(s.note) - 1]}</span><div><span className="chiffre num" style={{ fontSize: 32, lineHeight: "38px" }}>{note5(s.note)}</span><span className="doux"> sur 5, {pluriel(s.nombre, "réponse")}</span></div></div>
      <ul className="criteres" style={{ marginTop: 12 }}>{s.par.map((q) => <li key={q.id} className="critere"><span>{q.nom}</span><span className={`piste ${q.note === null ? "" : q.note >= 4 ? "ok" : q.note >= 2.8 ? "attention" : "alerte"}`}>{q.note !== null && <i style={{ width: `${q.note * 20}%` }} />}</span><b className="num">{q.note === null ? "–" : note5(q.note)}</b></li>)}</ul></>}
      <p className="note-texte" style={{ marginTop: 12 }}>Ces avis ne changent jamais l'indice comptable.</p></section>
      {l.length > 0 && <section className="carte"><h2>Réponses</h2><ul className="lignes">{[...l].reverse().map((a) => <li key={a.id}><div className="rang"><span className="qui"><span className="fort">{a.qui || "Anonyme"}</span> <span className="doux petit">{date(a.date)}</span>{a.commentaire && <><br />{a.commentaire}</>}</span><button className="lien" onClick={() => modifierDossier((d) => ({ ...d, avis: d.avis?.filter((x) => x.id !== a.id) }), "Avis supprimé.")}>Supprimer</button></div></li>)}</ul></section>}</div>
  </div>;
}
