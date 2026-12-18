// Postes de charges, factures, banque et copropriétaires.
import { useContext, useMemo, useState } from "react";
import { nomCourt, toutAnalyser } from "./analyses.ts";
import { ouvertes, type Cible, type Commun } from "./commun.ts";
import { aTraiter, type Constat, type Poste } from "./controles.ts";
import { date, ecart, euros, pluriel, pourcent, sansAccent } from "./format.ts";
import { Colonnes, Mini } from "./Graphes.tsx";
import type { Coproprietaire, Mouvement } from "./modele.ts";
import { pointer, type LigneFacture } from "./pointage.ts";
import { cleTiers, tiersDe, type Facture, type Lien, type Unite } from "./rapprochement.ts";
import { Choix, Constats, Dialogue, G, Icone, Liste, Recherche, Rien, Tableau, Voir, type Colonne } from "./ui.tsx";

const RISQUES: Record<Poste["etat"], string> = { ok: "Faible", attention: "Moyen", alerte: "Élevé", vide: "Sans dépense" };
const ImporterD = ({ aller, titre, texte }: { aller: Commun["aller"]; titre: string; texte: string }) => <div className="carte"><Rien titre={titre}><p>{texte}</p><button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;
const garder = (q: string) => { const mots = sansAccent(q).split(/\s+/).filter(Boolean); return (s: string) => { const t = sansAccent(s); return mots.every((m) => t.includes(m)); }; };

/** Bouton vers la facture d'origine, quand elle a été déposée. */
export function Justificatif({ b, f }: { b: Commun["b"]; f: Facture }) {
  const voir = useContext(Voir), l = b.ctx.justificatifs.get(f.id);
  return l?.length ? <button className="lien" onClick={(e) => { e.stopPropagation(); voir(l[0].id); }}>Voir{l.length > 1 ? ` (${l.length})` : ""}</button> : <span className="doux">Absente</span>;
}
const enBanque = (b: Commun["b"], f: Facture, l = b.ctx.trace?.parEcriture.get(f.id)) => !b.ctx.trace ? <span className="doux">Pas de relevé</span> : l ? <span className={`badge ${l.ecart ? "attention" : "ok"}`}>{l.ecart ? `Écart ${euros(Math.abs(l.ecart))}` : `Payée le ${date(l.banque[0].date)}`}</span> : f.montant > 0 ? <span className="doux">Avoir</span> : <span className="badge alerte">Introuvable</span>;

/* ======================================================= Postes */
export function PagePostes({ b, ex, dossier, aller, cible }: Commun & { cible: Cible }) {
  const [choix, setChoix] = useState(cible.poste ?? ""), [q, setQ] = useState(""), [risque, setRisque] = useState("");
  const bilans = toutAnalyser(dossier).bilans, p = b.postes.find((x) => x.compte === choix);
  const suite = (compte: string) => bilans.filter((x) => x.ctx.charges.length).map((x) => x.postes.find((y) => y.compte === compte)?.realise ?? 0);
  if (!b.postes.length) return <ImporterD aller={aller} titre="Aucun poste de charges" texte="Importez le grand livre, le relevé des dépenses ou le budget." />;
  if (p) return <FichePoste {...{ b, ex, dossier, aller, p }} fermer={() => setChoix("")} />;
  const g = garder(q), l = b.postes.filter((x) => g(`${x.compte} ${x.nom}`) && (!risque || x.etat === risque)), t = (f: (x: Poste) => number | null) => euros(l.reduce((s, x) => s + (f(x) ?? 0), 0));
  const colonnes: Colonne<Poste>[] = [
    { nom: "Compte", val: (x) => x.compte, pied: "Total" }, { nom: "Poste", val: (x) => x.nom, rendu: (x) => <span className="fort">{x.nom}</span> },
    { nom: "Dépensé", d: true, val: (x) => x.realise, rendu: (x) => euros(x.realise), pied: t((x) => x.realise) }, { nom: "Budget", d: true, val: (x) => x.budget, rendu: (x) => (x.budget === null ? <span className="doux">Non prévu</span> : euros(x.budget)), pied: t((x) => x.budget) },
    { nom: "Écart", d: true, val: (x) => (x.budget === null ? null : x.realise - x.budget), rendu: (x) => { const e = x.budget ? x.realise / x.budget - 1 : null; return x.budget === null ? "" : <>{euros(x.realise - x.budget)}{e !== null && <div className="petit"><span className={e > ex.parametres.toleranceBudget / 100 ? "hausse" : "doux"}>{ecart(e)}</span></div>}</>; } },
    { nom: "Année d'avant", d: true, val: (x) => x.precedent, rendu: (x) => (x.precedent === null ? "" : <>{euros(x.precedent)}{x.precedent ? <div className="petit doux">{ecart(x.realise / x.precedent - 1)}</div> : null}</>), pied: t((x) => x.precedent) },
    ...(bilans.length > 1 ? [{ nom: "Évolution", rendu: (x: Poste) => <Mini l={suite(x.compte)} /> }] : []),
    { nom: "Factures", d: true, val: (x) => x.factures.length }, { nom: "Fournisseurs", d: true, val: (x) => new Set(x.factures.map((f) => cleTiers(f.tiers))).size },
    { nom: "Risque", val: (x) => ["vide", "ok", "attention", "alerte"].indexOf(x.etat), rendu: (x) => <span className={`badge ${x.etat === "vide" ? "neutre" : x.etat}`}>{RISQUES[x.etat]}</span> },
  ];
  return <><div className="filtres"><Recherche valeur={q} changer={setQ} texte="Compte ou poste" /><Liste nom="Risque" valeur={risque} changer={setRisque} options={[["", "Tous les risques"], ["alerte", "Risque élevé"], ["attention", "Risque moyen"], ["ok", "Risque faible"]]} /></div>
    <Tableau lignes={l} colonnes={colonnes} cle={(x) => x.compte} clic={(x) => setChoix(x.compte)} vide="Aucun poste ne correspond." /></>;
}
function FichePoste({ b, ex, dossier, aller, p, fermer }: Pick<Commun, "b" | "ex" | "dossier" | "aller"> & { p: Poste; fermer: () => void }) {
  const bilans = toutAnalyser(dossier).bilans.filter((x) => x.ctx.charges.length), tiers = [...new Set(p.factures.map((f) => f.tiers).filter(Boolean))];
  const [n, setN] = useState("5"), suite = bilans.slice(n === "0" ? 0 : -Number(n));
  return <>
    <div><button className="btn" onClick={fermer}><Icone c={G.gauche} />Tous les postes</button></div>
    <section className="carte detail"><div><div className="haut"><span className={`badge ${p.etat === "vide" ? "neutre" : p.etat}`}>{p.etat === "vide" ? "Sans dépense" : `Risque ${RISQUES[p.etat].toLowerCase()}`}</span><span className="doux">Compte {p.compte}</span></div><h2>{p.nom}</h2></div>
      <div className="parts">
        <div><span className="chiffre num">{euros(p.realise)}</span><span className="petit doux">dépensés</span></div>
        {p.budget !== null && <div><span className="chiffre num">{euros(p.budget)}</span><span className="petit doux">prévus{p.budget ? ` (${ecart(p.realise / p.budget - 1)})` : ""}</span></div>}
        {p.precedent !== null && <div><span className="chiffre num">{euros(p.precedent)}</span><span className="petit doux">l'exercice précédent{p.precedent ? ` (${ecart(p.realise / p.precedent - 1)})` : ""}</span></div>}
        {p.vuEnBanque !== null && <div><span className="chiffre num">{pourcent(Math.floor(p.vuEnBanque * 100) / 100)}</span><span className="petit doux">retrouvés en banque</span></div>}
      </div>
      {tiers.length > 0 && <div className="vignettes">{tiers.map((x) => <button className="ref" key={x} onClick={() => aller("fournisseurs", { fournisseur: x })}><Icone c={G.camion} />{x}</button>)}</div>}
    </section>
    <div className="colonnes">
      {bilans.length > 1 && <section className="carte"><div className="titre-carte"><h2>D'une année à l'autre</h2>{bilans.length > 3 && <Choix nom="Exercices" options={[["3", "3"], ["5", "5"], ["10", "10"], ["0", "Tous"]]} valeur={n} changer={setN} />}</div>
        <Colonnes titre={p.nom} repere="budget voté" l={suite.map((x) => { const y = x.postes.find((z) => z.compte === p.compte); return { nom: nomCourt(x.ctx.ex), valeur: y?.realise ?? 0, repere: y?.budget, alerte: y?.etat === "alerte" }; })} /></section>}
      <section className="carte"><h2>Anomalies de ce poste</h2>{p.constats.length ? <Constats l={p.constats} ouvrir={(k) => aller("anomalies", { constat: k.id })} sombre={(k) => !aTraiter(ex, k)} /> : <p className="doux">Aucune.</p>}</section>
    </div>
    <h2>Factures</h2>
    <Tableau lignes={p.factures} cle={(f) => f.id} vide="Aucune facture sur ce poste." colonnes={[
      { nom: "Date", val: (f) => f.date, rendu: (f) => date(f.date) }, { nom: "Pièce", val: (f) => f.piece, rendu: (f) => f.piece || <span className="negatif">Sans numéro</span> }, { nom: "Fournisseur et objet", val: (f) => f.tiers, rendu: (f) => <><span className="fort">{f.tiers}</span><div className="doux petit">{f.ecritures[0].libelle}</div></> },
      { nom: "Montant", d: true, val: (f) => -f.montant, rendu: (f) => euros(-f.montant) }, { nom: "Banque", rendu: (f) => enBanque(b, f) }, { nom: "Facture", rendu: (f) => <Justificatif b={b} f={f} /> }]} />
  </>;
}

/* ======================================================= Factures */
export function PageFactures({ b, ex, aller }: Commun) {
  const p = useMemo(() => pointer(b), [b]), [vue, setVue] = useState<"verifier" | "toutes" | "sorties">("verifier"), [q, setQ] = useState("");
  if (!p.factures.length) return <ImporterD aller={aller} titre="Aucune facture à pointer" texte="Importez le grand livre ou le relevé des dépenses, puis les relevés de banque." />;
  const ouvrir = (k: Constat) => aller("anomalies", { constat: k.id }), aVerifier = p.factures.filter((x) => !x.verifiee), bonnes = p.factures.length - aVerifier.length, g = garder(q);
  const liste = (titre: string, l: Constat[], vide: string) => <section className="carte"><div className="titre-carte"><h2>{titre}</h2><span className={`badge ${l.length ? "alerte" : "ok"}`}>{l.length}</span></div>{l.length ? <div className="lignes defile"><Constats l={l} ouvrir={ouvrir} /></div> : <p className="doux">{vide}</p>}</section>;
  const colonnes: Colonne<LigneFacture>[] = [
    { nom: "Date", val: (x) => x.f.date, rendu: (x) => date(x.f.date) }, { nom: "Pièce", val: (x) => x.f.piece, rendu: (x) => x.f.piece || <span className="negatif">Sans numéro</span> }, { nom: "Fournisseur et objet", val: (x) => x.f.tiers, rendu: (x) => <><span className="fort">{x.f.tiers}</span><div className="doux petit">{x.f.ecritures[0].libelle}</div></> },
    { nom: "Montant", d: true, val: (x) => -x.f.montant, rendu: (x) => euros(-x.f.montant) }, { nom: "Comptée", val: (x) => (x.double ? 0 : 1), rendu: (x) => (x.double ? <span className="badge alerte">En double</span> : "Une fois") }, { nom: "Banque", val: (x) => (x.lien ? (x.lien.ecart ? 1 : 2) : 0), rendu: (x) => enBanque(b, x.f, x.lien ?? undefined) },
    { nom: "Facture", val: (x) => (b.ctx.justificatifs.has(x.f.id) ? 1 : 0), rendu: (x) => <Justificatif b={b} f={x.f} /> }, { nom: "Anomalies", val: (x) => x.constats.length, rendu: (x) => (x.constats.length ? <button className="lien" onClick={() => ouvrir(x.constats[0])}>{pluriel(x.constats.length, "anomalie")}</button> : "") },
  ];
  return <>
    <section className="carte"><div className="titre-carte"><h2>{bonnes} {bonnes > 1 ? "factures vérifiées" : "facture vérifiée"} sur {p.factures.length}</h2><b className="num">{pourcent(Math.floor((bonnes / p.factures.length) * 100) / 100)}</b></div><div className="piste ok"><i style={{ width: `${(bonnes / p.factures.length) * 100}%` }} /></div>
      <p className="note-texte" style={{ marginTop: 10 }}>Une facture est vérifiée quand elle a un numéro, n'est comptée qu'une fois et correspond à un paiement du même montant.</p>
      {!ex.mouvements.length && <p className="erreur" style={{ marginTop: 8 }}><Icone c={G.alerte} />Sans relevé de banque, une dépense cachée ne peut pas être vue.</p>}</section>
    <div className="colonnes">{liste("Comptées ou payées deux fois", p.doubles, "Aucun double à traiter.")}{liste("Écritures manquantes", p.manques, "Aucune écriture manquante.")}</div>
    <div className="filtres"><Choix nom="Vue" options={[["verifier", `À vérifier (${aVerifier.length})`], ["toutes", `Toutes (${p.factures.length})`], ["sorties", `Sorties d'argent sans facture (${p.sorties.length})`]]} valeur={vue} changer={setVue} /><Recherche valeur={q} changer={setQ} texte="Fournisseur, pièce ou montant" /></div>
    {vue === "sorties" ? <Tableau lignes={p.sorties.filter(({ m }) => g(`${m.libelle} ${euros(m.montant)}`))} cle={(x) => x.m.id} vide="Aucune sortie d'argent sans facture." colonnes={[{ nom: "Date", val: (x) => x.m.date, rendu: (x) => date(x.m.date) }, { nom: "Libellé du relevé", val: (x) => x.m.libelle }, { nom: "Montant", d: true, val: (x) => x.m.montant, rendu: (x) => euros(x.m.montant) }, { nom: "Comptes du syndic", rendu: (x) => (x.constat ? <button className="lien" onClick={() => ouvrir(x.constat!)}>Absente des comptes</button> : x.ecrite ? "Inscrite, sans facture de l'exercice" : "Absente, déjà justifiée") }]} />
      : <Tableau lignes={(vue === "toutes" ? p.factures : aVerifier).filter(({ f }) => g(`${f.tiers} ${f.ecritures[0].libelle} ${f.piece} ${euros(-f.montant)}`))} colonnes={colonnes} cle={(x) => x.f.id} vide={vue === "verifier" && !q ? "Toutes les factures sont vérifiées." : "Aucune facture trouvée."} />}
  </>;
}

/* ======================================================= Banque */
const decrireUnite = (u: Unite) => { const e = u.ecritures[0]; return { titre: e.libelle || tiersDe(e), sous: [e.tiers, e.piece, `compte ${e.compte}`].filter(Boolean).join(", ") }; };
export function PageBanque({ b, ex, modifier, aller }: Commun) {
  const r = b.ctx.rapprochement, [vue, setVue] = useState<"seuls" | "ecarts" | "liens">("seuls"), [q, setQ] = useState(""), [aValider, setAValider] = useState(""), [bs, setBs] = useState<string[]>([]), [us, setUs] = useState<string[]>([]);
  if (!r) return <ImporterD aller={aller} titre="Il manque un des deux côtés" texte="Le rapprochement compare les comptes du syndic aux relevés de banque du même exercice." />;
  const g = garder(q), valides = new Set(ex.valides), basculer = (l: string[], id: string) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]), parDate = <T extends { date: string }>(l: T[]) => [...l].sort((x, y) => (x.date < y.date ? -1 : 1));
  const banque = parDate(r.banqueSeule).filter((m) => g(`${m.libelle} ${euros(m.montant)}`)), unites = parDate(r.unitesSeules).filter((u) => g(`${u.texte} ${euros(u.montant)}`));
  const exacts = r.liens.filter((l) => !l.ecart), ecarts = r.liens.filter((l) => l.ecart), valide = (l: Lien) => l.banque.every((m) => valides.has(m.id)), reste = exacts.filter((l) => !valide(l));
  const sb = r.banqueSeule.filter((m) => bs.includes(m.id)).reduce((s, m) => s + m.montant, 0), su = r.unitesSeules.filter((u) => us.includes(u.ecritures[0].id)).reduce((s, u) => s + u.montant, 0);
  const valider = (l: Lien[], oui: boolean, texte?: string) => { const ids = new Set(l.flatMap((x) => x.banque.map((m) => m.id))); modifier({ valides: oui ? [...new Set([...ex.valides, ...ids])] : ex.valides.filter((i) => !ids.has(i)) }, texte); };
  const separer = (l: Lien) => { const ids = l.banque.map((m) => m.id); modifier({ liens: ex.liens.filter((x) => !x.banque.some((i) => ids.includes(i))), delies: [...new Set([...ex.delies, ...ids])], valides: ex.valides.filter((i) => !ids.includes(i)) }, "Rapprochement annulé."); };
  const lignes = (vue === "ecarts" ? ecarts : exacts).filter((l) => (!aValider || valide(l) === (aValider === "oui")) && g(`${l.banque.map((m) => `${m.libelle} ${euros(m.montant)}`).join(" ")} ${l.unites.map((u) => u.texte).join(" ")}`)).sort((x, y) => (x.banque[0].date < y.banque[0].date ? -1 : 1));
  const anomalies = ouvertes(ex, b.constats).filter((k) => k.famille === "banque"), somme = (l: Mouvement[]) => l.reduce((s, m) => s + m.montant, 0);
  const tuile = (v: typeof vue, classe: string, n: number, texte: string) => <button className={`feu ${classe} ${vue === v ? "actif" : ""}`} aria-pressed={vue === v} onClick={() => setVue(v)}><span className="chiffre num">{n}</span>{texte}</button>;
  return <>
    <div className="feux" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>{tuile("liens", "ok", exacts.length, "Opérations rapprochées")}{tuile("seuls", "attention", r.banqueSeule.length + r.unitesSeules.length, "Opérations non rapprochées")}{tuile("ecarts", "alerte", ecarts.length, "Montants différents")}</div>
    <div className="colonnes"><section className="carte"><h2>Comptes</h2><div className="pile">{ex.comptesBancaires.filter((c) => ex.mouvements.some((m) => m.compteId === c.id)).map((c) => {
      const l = ex.mouvements.filter((m) => m.compteId === c.id), ok = l.filter((m) => r.parBanque.has(m.id) && !r.parBanque.get(m.id)!.ecart).length;
      return <div key={c.id}><div className="titre-carte" style={{ marginBottom: 6 }}><h3>{c.nom}</h3><span className="num">{c.cloture === null ? "" : euros(c.cloture)}</span></div><div className="piste ok"><i style={{ width: `${(ok / l.length) * 100}%` }} /></div><span className="petit doux">{ok} sur {pluriel(l.length, "mouvement")} rapprochés, {l.filter((m) => valides.has(m.id)).length} validés par vous. Entrées {euros(somme(l.filter((m) => m.montant > 0)))}, sorties {euros(somme(l.filter((m) => m.montant < 0)))}.</span></div>; })}
      {!b.ctx.tresorerie && <p className="note-texte">Vos comptes n'ont pas le compte de banque (512). Les factures sont comparées directement aux paiements.</p>}</div></section>
      <section className="carte"><div className="titre-carte"><h2>Anomalies en banque</h2><span className={`badge ${anomalies.length ? "alerte" : "ok"}`}>{anomalies.length}</span></div>{anomalies.length ? <div className="lignes defile" style={{ maxHeight: 190 }}><Constats l={anomalies} ouvrir={(k) => aller("anomalies", { constat: k.id })} /></div> : <p className="doux">Aucune.</p>}</section></div>
    <div className="filtres"><Recherche valeur={q} changer={setQ} texte="Libellé ou montant" />
      {vue !== "seuls" && <Liste nom="Validation" valeur={aValider} changer={setAValider} options={[["", "Validés ou non"], ["non", "À valider"], ["oui", "Validés"]]} />}<span className="pousse" />
      {vue === "liens" && <button className="btn principal" disabled={!reste.length} onClick={() => valider(reste, true, `${pluriel(reste.length, "rapprochement validé", "rapprochements validés")}.`)}><Icone c={G.coche} />{reste.length ? `Valider les ${reste.length} montants exacts` : "Tout est validé"}</button>}
      {vue === "seuls" && (bs.length > 0 || us.length > 0) && <><span className="num">{bs.length && us.length ? (sb === su ? "Les montants sont égaux" : `Écart : ${euros(sb - su)}`) : "Choisissez une ligne de chaque côté"}</span>
        <button className="btn principal" disabled={!bs.length || !us.length} onClick={() => { modifier({ liens: [...ex.liens, { banque: bs, ecritures: us }], delies: ex.delies.filter((i) => !bs.includes(i)), valides: [...new Set([...ex.valides, ...bs])] }, "Lignes rapprochées."); setBs([]); setUs([]); }}><Icone c={G.lien} />Rapprocher</button></>}</div>
    {vue === "seuls" ? <div className="colonnes">
      <section className="carte"><h2>Sur le relevé, pas dans les comptes</h2>{banque.length ? <ul className="lignes">{banque.slice(0, 200).map((m) => <li key={m.id}><label className="rang"><input type="checkbox" checked={bs.includes(m.id)} onChange={() => setBs(basculer(bs, m.id))} /><span className="qui">{m.libelle}<br /><span className="doux petit">{date(m.date)}</span></span><b className="num">{euros(m.montant)}</b></label></li>)}</ul> : <p className="doux">Rien à afficher.</p>}</section>
      <section className="carte"><h2>Dans les comptes, pas sur le relevé</h2>{unites.length ? <ul className="lignes">{unites.slice(0, 200).map((u) => { const x = decrireUnite(u), id = u.ecritures[0].id; return <li key={id}><label className="rang"><input type="checkbox" checked={us.includes(id)} onChange={() => setUs(basculer(us, id))} /><span className="qui">{x.titre}<br /><span className="doux petit">{date(u.date)}, {x.sous}</span></span><b className="num">{euros(u.montant)}</b></label></li>; })}</ul> : <p className="doux">Rien à afficher.</p>}</section>
    </div> : <Tableau lignes={lignes} cle={(l) => l.banque[0].id} vide={vue === "ecarts" ? "Aucun montant différent." : "Aucune opération ne correspond."} colonnes={[
      { nom: "Relevé de banque", val: (l) => l.banque[0].date, rendu: (l) => l.banque.map((m) => <div key={m.id}>{date(m.date)} {m.libelle}</div>) }, { nom: "Comptes du syndic", val: (l) => l.unites[0]?.date, rendu: (l) => l.unites.map((u) => <div key={u.ecritures[0].id}>{date(u.date)} {decrireUnite(u).titre}</div>) },
      { nom: "Montant", d: true, val: (l) => somme(l.banque), rendu: (l) => euros(somme(l.banque)) }, { nom: "Délai", d: true, val: (l) => l.delai, rendu: (l) => `${l.delai} j` }, { nom: "Résultat", val: (l) => Math.abs(l.ecart), rendu: (l) => <span className={`badge ${l.ecart ? "alerte" : "ok"}`}>{l.ecart ? `Écart ${euros(Math.abs(l.ecart))}` : l.type === "manuel" ? "Fait à la main" : l.type === "groupe" ? "Groupé" : "Exact"}</span> },
      { nom: "Votre avis", rendu: (l) => <span className="haut"><button className={valide(l) ? "badge ok" : "lien"} title={valide(l) ? "Retirer la validation" : undefined} onClick={() => valider([l], !valide(l))}>{valide(l) ? "Validé" : "Valider"}</button><button className="lien" onClick={() => separer(l)}>Séparer</button></span> }]} />}
  </>;
}

/* ======================================================= Copropriétaires */
const CATEGORIES: [string, RegExp][] = [["Eau, énergie et fournitures", /^60/], ["Services et entretien", /^61/], ["Syndic et administration", /^62/], ["Impôts et personnel", /^6[34]/], ["Travaux et frais financiers", /^6[5-8]/]];
export function PageCoproprietaires({ b, ex, aller }: Commun) {
  const l = ex.coproprietaires, [q, setQ] = useState(""), [bat, setBat] = useState(""), [filtre, setFiltre] = useState(""), [choix, setChoix] = useState<Coproprietaire | null>(null);
  if (!l.length) return <ImporterD aller={aller} titre="L'immeuble est vide" texte="Importez la liste du syndic : nom, lots, tantièmes et solde dû." />;
  const t = l.reduce((s, p) => s + p.tantiemes, 0), attendu = b.ctx.dossier.copro.tantiemes, du = l.reduce((s, p) => s + Math.max(0, p.solde ?? 0), 0), appels = l.reduce((s, p) => s + (p.appels ?? 0), 0), batiments = [...new Set(l.map((p) => p.batiment ?? "").filter(Boolean))].sort();
  const part = (p: Coproprietaire) => (t && p.tantiemes ? p.tantiemes / t : null), theorique = (p: Coproprietaire) => (appels && part(p) !== null ? Math.round(appels * part(p)!) : null);
  const g = garder(q), vus = l.filter((p) => g(`${p.nom} ${p.lots}`) && (!bat || p.batiment === bat) && (!filtre || (filtre === "du" ? (p.solde ?? 0) > 0 : p.appels !== null && theorique(p) !== null && Math.abs(p.appels - theorique(p)!) > Math.max(1000, theorique(p)! * 0.05))));
  const constats = b.constats.filter((k) => k.famille === "coproprietaires" || k.code === "C15"), somme = (f: (p: Coproprietaire) => number | null | undefined, x = vus) => x.reduce((s, p) => s + (f(p) ?? 0), 0);
  const charges = CATEGORIES.map(([nom, m]) => [nom, b.ctx.charges.filter((e) => m.test(e.compte)).reduce((s, e) => s + e.debit - e.credit, 0)] as const).filter(([, v]) => v);
  return <>
    <div className="tuiles"><div className="tuile"><span className="doux">Copropriétaires</span><span className="chiffre num">{l.length}</span><span className="petit doux">{batiments.length > 1 ? pluriel(batiments.length, "bâtiment") : ""}</span></div>
      <div className="tuile"><span className="doux">Tantièmes</span><span className="chiffre num">{t.toLocaleString("fr-FR")}</span><span className={`petit ${attendu && t && t !== attendu ? "negatif" : "doux"}`}>{attendu ? `sur ${attendu.toLocaleString("fr-FR")} au règlement` : "total du règlement inconnu"}</span></div>
      <div className="tuile"><span className="doux">Provisions appelées</span><span className="chiffre num">{appels ? euros(appels) : "Inconnues"}</span></div><div className="tuile"><span className="doux">Impayés</span><span className="chiffre num">{euros(du)}</span><span className="petit doux">{pluriel(l.filter((p) => (p.solde ?? 0) > 0).length, "compte débiteur", "comptes débiteurs")}</span></div></div>
    <div className="colonnes">
      <section className="carte"><h2>Anomalies</h2>{constats.length ? <Constats l={constats} ouvrir={(k) => aller("anomalies", { constat: k.id })} sombre={(k) => !aTraiter(ex, k)} /> : <p className="doux">Aucune.</p>}</section>
      {batiments.length > 1 && <section className="carte"><h2>Par bâtiment</h2><div className="preuves"><table><thead><tr><th>Bâtiment</th><th className="d">Tantièmes</th><th className="d">Appelé</th><th className="d">Impayés</th></tr></thead><tbody>{batiments.map((x) => { const y = l.filter((p) => p.batiment === x); return <tr key={x}><td className="fort">{x}</td><td className="d">{somme((p) => p.tantiemes, y).toLocaleString("fr-FR")}</td><td className="d">{euros(somme((p) => p.appels, y))}</td><td className="d">{euros(somme((p) => Math.max(0, p.solde ?? 0), y))}</td></tr>; })}</tbody></table></div></section>}
    </div>
    <div className="filtres"><Recherche valeur={q} changer={setQ} texte="Nom ou lot" />{batiments.length > 1 && <Liste nom="Bâtiment" valeur={bat} changer={setBat} options={[["", "Tous les bâtiments"], ...batiments.map((x): [string, string] => [x, `Bâtiment ${x}`])]} />}<Liste nom="Situation" valeur={filtre} changer={setFiltre} options={[["", "Toutes les situations"], ["du", "Avec un impayé"], ["ecart", "Appel différent de la quote-part"]]} /></div>
    <Tableau lignes={vus} cle={(p) => p.id} clic={setChoix} vide="Aucun copropriétaire ne correspond." colonnes={[
      { nom: "Copropriétaire", val: (p) => p.nom, rendu: (p) => <span className="fort">{p.nom}</span>, pied: "Total" }, { nom: "Lots", val: (p) => p.lots }, ...(batiments.length ? [{ nom: "Bâtiment", val: (p: Coproprietaire) => p.batiment }] : []), { nom: "Tantièmes", d: true, val: (p) => p.tantiemes, rendu: (p) => (p.tantiemes ? p.tantiemes.toLocaleString("fr-FR") : ""), pied: somme((p) => p.tantiemes).toLocaleString("fr-FR") },
      { nom: "Appelé", d: true, val: (p) => p.appels, rendu: (p) => (p.appels === null ? "" : euros(p.appels)), pied: euros(somme((p) => p.appels)) }, { nom: "Quote-part théorique", d: true, val: theorique, rendu: (p) => (theorique(p) === null ? "" : euros(theorique(p)!)) },
      { nom: "Solde dû", d: true, val: (p) => p.solde, rendu: (p) => <span className={(p.solde ?? 0) > 0 ? "negatif fort" : ""}>{p.solde === null ? "" : euros(p.solde)}</span>, pied: euros(somme((p) => Math.max(0, p.solde ?? 0))) }]} />
    {choix && <Dialogue titre={choix.nom} fermer={() => setChoix(null)}><div className="pile"><p className="doux">{[choix.lots && `Lot ${choix.lots}`, choix.batiment && `bâtiment ${choix.batiment}`, choix.tantiemes && `${choix.tantiemes.toLocaleString("fr-FR")} tantièmes`].filter(Boolean).join(", ")}</p>
      {part(choix) !== null ? <><div className="preuves"><table><thead><tr><th>Catégorie de charges</th><th className="d">Copropriété</th><th className="d">Sa part</th></tr></thead><tbody>{charges.map(([nom, v]) => <tr key={nom}><td>{nom}</td><td className="d">{euros(v)}</td><td className="d">{euros(v * part(choix)!)}</td></tr>)}</tbody><tfoot><tr><td>Total</td><td className="d">{euros(charges.reduce((s, [, v]) => s + v, 0))}</td><td className="d">{euros(charges.reduce((s, [, v]) => s + v, 0) * part(choix)!)}</td></tr></tfoot></table></div>
        <p className="note-texte">Calcul sur les tantièmes généraux ({pourcent(part(choix)!, 2)}). Les clés particulières, comme l'ascenseur ou le chauffage, peuvent changer la part réelle.</p></> : <p className="doux">Ses tantièmes ne sont pas connus : sa part ne peut pas être calculée.</p>}</div></Dialogue>}
  </>;
}

