// Rapport d'audit, courrier au syndic et relance, en pages prêtes à devenir des PDF.
import { confiance, direCertitude } from "./confiance.ts";
import { appliquer, decrire, origineDe } from "./corrections.ts";
import { aTraiter, FAMILLES, GRAVITES, type Bilan, type Constat } from "./controles.ts";
import { nomRef } from "./droit.ts";
import { aujourdhui, date, ecart, euros, eurosRonds, pluriel, pourcent } from "./format.ts";
import type { Fiche } from "./fournisseurs.ts";
import { attente, DELAI_REPONSE, verdict, type Indice } from "./indice.ts";
import type { Dossier, Exercice, Statut } from "./modele.ts";
import { estCharge, estCourante } from "./plan.ts";
import { recettesDe, type Pluriannuel } from "./pluriannuel.ts";
import { estDouble } from "./pointage.ts";
import { estANouveau } from "./rapprochement.ts";

export const STATUTS: [Statut, string][] = [["ouverte", "À traiter"], ["demandee", "Demandé au syndic"], ["justifiee", "Justifiée"], ["corrigee", "Corrigée"], ["confirmee", "Confirmée"]];
const nomStatut = (s: Statut | undefined) => STATUTS.find(([k]) => k === (s ?? "ouverte"))![1];
const nomGravite = (k: Constat) => GRAVITES.find(([g]) => g === k.gravite)![1];
const h = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const page = (titre: string, corps: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${h(titre)}</title><style>
@page{size:A4;margin:16mm 15mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:13px/1.5 "Segoe UI",sans-serif;color:#16244a;max-width:820px;margin:32px auto;padding:0 20px}@media print{body{margin:0;padding:0;max-width:none}}
h1{font-size:32px;line-height:1.15;margin:0 0 8px;letter-spacing:-.02em}h2{font-size:19px;margin:30px 0 8px;break-after:avoid}h3{font-size:14.5px;margin:0 0 4px;break-after:avoid}
p{margin:0 0 8px}.doux{color:#54607e}.bloc{border-top:1px solid #d5dced;padding:12px 0;break-inside:avoid}table{border-collapse:collapse;width:100%;font-size:11.5px;margin:8px 0}
td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #e1e6f2;vertical-align:top}th{font-weight:600;color:#54607e}tr{break-inside:avoid}.d{text-align:right;white-space:nowrap}
.g{font-size:11px;font-weight:600;padding:2px 9px;border-radius:9px;background:#e8ecf7}.critique,.majeure,.alerte{background:#ffe1da;color:#9c2410}.mineure,.attention{background:#ffefc2;color:#6b4700}.ok{background:#d8f3e5;color:#0b5c39}
.entete{background:#16244a;color:#fff;border-radius:18px;padding:26px 28px;display:flex;gap:24px;align-items:center;margin-bottom:22px}.entete .doux{color:#b9c5e6}.entete>div:first-child{flex:1}
.cles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0}.cles div{background:#f2f5fc;border-radius:12px;padding:10px 12px}.cles b{display:block;font-size:17px}
.piste{height:8px;background:#e1e6f2;border-radius:4px;min-width:150px;margin-top:5px}.piste i{display:block;height:8px;border-radius:4px;background:#16a06a}.piste .a{background:#f3a712}.piste .r{background:#ef5b3c}
ol li{margin-bottom:10px;break-inside:avoid}</style></head><body>${corps}</body></html>`;

function preuves(k: Constat): string {
  const l = [
    ...k.ecritures.map((e) => [date(e.date), `Compte ${e.compte}`, e.piece, [e.tiers, e.libelle].filter(Boolean).join(", "), euros(e.debit - e.credit)]),
    ...k.banque.map((m) => [date(m.date), "Banque", "", m.libelle, euros(m.montant)]),
  ];
  if (!l.length) return "";
  return `<table><tr><th>Date</th><th>Origine</th><th>Pièce</th><th>Libellé</th><th class="d">Montant</th></tr>${l.slice(0, 15).map((x) => `<tr>${x.map((v, i) => `<td${i === 4 ? ' class="d"' : ""}>${h(v)}</td>`).join("")}</tr>`).join("")}</table>${l.length > 15 ? `<p class="doux">Et ${pluriel(l.length - 15, "autre ligne", "autres lignes")}.</p>` : ""}`;
}
/** Les cellules sont déjà du HTML sûr ; seuls les titres sont échappés ici. */
const tableau = (titres: string[], lignes: string[][], droites: number[]) => `<table><tr>${titres.map((t, i) => `<th${droites.includes(i) ? ' class="d"' : ""}>${h(t)}</th>`).join("")}</tr>${lignes.map((l) => `<tr>${l.map((c, i) => `<td${droites.includes(i) ? ' class="d"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</table>`;

/** L'anneau de la note, en tête du rapport. */
function anneau(note: number | null): string {
  const c = 2 * Math.PI * 42, couleur = note === null ? "#5d6c98" : note >= 85 ? "#39c98d" : note >= 65 ? "#ffc53d" : "#ff7a5c";
  return `<svg width="118" height="118" viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke="#2c3c6b" stroke-width="10"/>${note === null ? "" : `<circle cx="50" cy="50" r="42" fill="none" stroke="${couleur}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(c * note) / 100} ${c}" transform="rotate(-90 50 50)"/>`}<text x="50" y="57" text-anchor="middle" font-size="27" font-weight="700" fill="#fff" font-family="Segoe UI">${note ?? "–"}</text><text x="50" y="70" text-anchor="middle" font-size="9" fill="#b9c5e6" font-family="Segoe UI">sur 100</text></svg>`;
}
function bloc(d: Dossier, ex: Exercice, k: Constat): string {
  const s = ex.suivis[k.id], docs = k.pieces.flatMap((i) => d.pieces?.find((p) => p.id === i) ?? []);
  return `<div class="bloc"><h3>${h(k.titre)}</h3><p><span class="g ${k.gravite}">${nomGravite(k)}</span> <span class="g">${direCertitude(k)}, confiance ${confiance(k)} %</span> <span class="doux">${nomStatut(s?.statut)}</span></p><p>${h(k.detail)}</p>${preuves(k)}${docs.length ? `<p class="doux">Documents : ${docs.slice(0, 12).map((p) => h(p.nom)).join(", ")}${docs.length > 12 ? "…" : ""}</p>` : ""}<p><b>À vérifier.</b> ${h(k.action)}</p>${(s?.commentaires ?? []).map((c) => `<p><b>Commentaire du ${date(c.date)}.</b> ${h(c.texte)}</p>`).join("")}${s?.note ? `<p><b>Note.</b> ${h(s.note)}</p>` : ""}<p class="doux">${k.refs.map(nomRef).map(h).join(" ; ")}</p></div>`;
}

/** Corrections de l'utilisateur et leur effet sur les charges de chaque exercice. Vide s'il n'y en a aucune. */
function corrections(d: Dossier, nom: (e: Exercice) => string): string {
  const l = (d.corrections ?? []).filter((c) => c.nature !== "ignorer").flatMap((c) => origineDe(d, c) ?? []), apres = appliquer(d);
  if (!l.length) return "";
  const charges = (e: Exercice) => e.ecritures.filter((x) => estCharge(x.compte) && !estANouveau(x)).reduce((s, x) => s + x.debit - x.credit, 0);
  const effets = d.exercices.flatMap((e, i) => (apres.exercices[i] === e ? [] : [[h(nom(e)), euros(charges(e)), euros(charges(apres.exercices[i])), euros(charges(apres.exercices[i]) - charges(e))]]));
  return `<h3 style="margin-top:14px">Corrections proposées</h3><p>Ces corrections sont celles de l'auteur du rapport. Les autres chiffres du rapport restent ceux du syndic.</p>${tableau(["Exercice", "Écriture", "Montant du syndic", "Correction", "Motif"], l.map((o) => [h(nom(o.ex)), `${date(o.e.date)} ${h([o.e.piece, o.e.tiers, o.e.libelle].filter(Boolean).join(", "))}`, euros(o.e.debit - o.e.credit), h(decrire(d, o, nom)), h(o.c!.motif)]), [2])}${tableau(["Exercice", "Charges du syndic", "Après correction", "Écart"], effets, [1, 2, 3])}`;
}

export interface Matiere { d: Dossier; b: Bilan; i: Indice; dateDroit: string; bilans: Bilan[]; annees: { ex: Exercice; indice: Indice }[]; fiches: Fiche[]; p: Pluriannuel; nomExercice: (e: Exercice) => string }
export function rapportHtml({ d, b, i, dateDroit, bilans, annees, fiches, p, nomExercice }: Matiere): string {
  const { ex } = b.ctx, r = b.ctx.rapprochement, ouverts = b.constats.filter((k) => aTraiter(ex, k) && k.gravite !== "info"), impossibles = b.controles.filter((c) => c.etat === "impossible" && !c.manque.startsWith("Remplacé"));
  const depenses = b.postes.reduce((s, x) => s + x.realise, 0), courantes = b.ctx.charges.filter((e) => estCourante(e.compte)).reduce((s, e) => s + e.debit - e.credit, 0), recettes = recettesDe(b);
  const doubles = ouverts.filter(estDouble), suspectes = ouverts.filter((k) => ["C21", "C06", "P05", "V01", "V02", "V03", "V05"].includes(k.code)), fournisseurs = fiches.filter((f) => f.constats.some((c) => aTraiter(c.ex, c.k)));
  const absentes = b.ctx.factures.filter((f) => f.montant < 0 && !b.ctx.justificatifs.has(f.id)), avecDocs = b.ctx.docs.some((x) => x.type === "facture" && x.exerciceId === ex.id);
  // Une anomalie déjà détaillée dans une section n'est pas répétée plus loin.
  const dits = new Set([...doubles, ...suspectes].map((k) => k.id)), blocs = (l: Constat[], vide: string) => (l.length ? l.map((k) => bloc(d, ex, k)).join("") : `<p>${vide}</p>`);
  const rep = i.reponses, barre = (n: number | null) => (n === null ? "Non vérifié" : `<div class="piste"><i class="${n >= 85 ? "" : n >= 65 ? "a" : "r"}" style="width:${Math.max(3, n)}%"></i></div>`);
  const risque = (e: string) => `<span class="g ${e}">${e === "alerte" ? "Élevé" : e === "attention" ? "Moyen" : "Faible"}</span>`;
  const autres = FAMILLES.filter(([f]) => f !== "banque").map(([f, nom]) => { const l = ouverts.filter((k) => k.famille === f && !dits.has(k.id)); return l.length ? `<h3 style="margin-top:14px">${nom}</h3>${blocs(l, "")}` : ""; }).join("");
  return page(`Rapport d'audit, ${d.copro.nom}`, `
<div class="entete"><div><h1>Rapport d'audit des comptes</h1><p>${h(d.copro.nom)}${d.copro.adresse ? `<br>${h(d.copro.adresse)}` : ""}</p><p class="doux">Exercice du ${date(ex.debut)} au ${date(ex.fin)}${d.copro.syndic ? `. Syndic : ${h(d.copro.syndic)}` : ""}<br>Rapport du ${date(aujourdhui())}</p></div>${anneau(i.note)}</div>
<h2>1. Synthèse générale</h2><p>${pluriel(ouverts.length, "anomalie")} à traiter, pour ${euros(b.enjeu)} à justifier. Une même somme n'est comptée qu'une fois. ${pluriel(b.controles.filter((c) => c.etat !== "impossible").length, "contrôle fait", "contrôles faits")}, ${pluriel(impossibles.length, "contrôle impossible", "contrôles impossibles")} faute de données.</p>
<div class="cles"><div><span class="doux">Dépenses</span><b>${euros(depenses)}</b></div><div><span class="doux">Recettes</span><b>${recettes ? euros(recettes) : "Inconnues"}</b></div><div><span class="doux">Écart au budget</span><b>${b.ctx.budgetCourant ? euros(courantes - b.ctx.budgetCourant) : "Sans budget"}</b></div><div><span class="doux">Doublons potentiels</span><b>${doubles.length}</b></div></div>
<h2>2. Indice de performance et de transparence du syndic</h2><p><b>${i.note === null ? "Trop peu de contrôles ont pu être faits pour donner une note." : `${i.note} sur 100 : ${verdict(i.note)}${i.provisoire ? ", à confirmer" : ""}.`}</b> ${pourcent(i.couverture)} des contrôles utiles ont pu être faits.${i.note !== null && i.potentiel! > i.note ? ` La note monterait à ${i.potentiel} si le syndic justifiait tous les points encore ouverts.` : ""}</p>
${tableau(["Critère", "Contrôles faits", "Points", "Résultat"], i.domaines.map((x) => [x.nom, `${x.faits} sur ${x.total}`, x.points === null ? "–" : `${x.points.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} / ${x.part}`, barre(x.note)]), [1, 2])}
${rep.demandes ? `<p>${pluriel(rep.demandes, "demande adressée", "demandes adressées")} au syndic, ${pluriel(rep.recues, "réponse reçue", "réponses reçues")}${rep.delai === null ? "" : ` en ${pluriel(rep.delai, "jour")} en moyenne`}, ${rep.enRetard} sans réponse après ${DELAI_REPONSE} jours.</p>` : ""}
<p class="doux">Un critère peu vérifié pèse moins dans la note globale. Cette mesure est propre à l'application : ce n'est pas une norme officielle et elle ne prouve pas une faute. Elle ne dit rien de la satisfaction des copropriétaires, qui se mesure par enquête.</p>
<h2>3. Analyse par exercice</h2>${tableau(["Exercice", "Dépenses", "Anomalies", "Somme à justifier", "Indice"], bilans.map((x) => [h(nomExercice(x.ctx.ex)), euros(x.postes.reduce((s, y) => s + y.realise, 0)), String(x.constats.filter((k) => aTraiter(x.ctx.ex, k) && k.gravite !== "info").length), euros(x.enjeu), String(annees.find((a) => a.ex.id === x.ctx.ex.id)?.indice.note ?? "Trop peu de données")]), [1, 2, 3, 4])}
<h2>4. Analyse poste par poste</h2>${tableau(["Poste", "Dépensé", "Budget", "Écart", "Exercice précédent", "Factures", "Risque"], b.postes.map((x) => [`${x.compte} ${h(x.nom)}`, euros(x.realise), x.budget === null ? "Non prévu" : euros(x.budget), x.budget ? ecart(x.realise / x.budget - 1) : "", x.precedent === null ? "" : euros(x.precedent), String(x.factures.length), risque(x.etat)]), [1, 2, 3, 4, 5])}
<h2>5. Rapprochement bancaire</h2>${r ? `<p>${ex.mouvements.filter((m) => r.parBanque.has(m.id) && !r.parBanque.get(m.id)!.ecart).length} mouvements rapprochés sur ${ex.mouvements.length}, dont ${ex.valides.length} validés à la main. ${r.banqueSeule.length} sur le relevé mais pas dans les comptes, ${r.unitesSeules.length} dans les comptes mais pas sur le relevé, ${r.liens.filter((l) => l.ecart).length} avec un montant différent.</p>` : "<p>Impossible : il faut les comptes du syndic et les relevés de banque.</p>"}${blocs(ouverts.filter((k) => k.famille === "banque" && !dits.has(k.id)), "Aucune anomalie bancaire.")}
<h2>6. Factures en double</h2>${blocs(doubles, "Aucun double repéré.")}
<h2>7. Factures à examiner</h2><p class="doux">Ces factures présentent des signes inhabituels. Aucune n'est déclarée fausse.</p>${blocs(suspectes.filter((k) => !doubles.includes(k)), "Aucune facture à signaler.")}
<h2>8. Fournisseurs</h2>${fournisseurs.length ? tableau(["Fournisseur", "Factures", "Total", "Anomalies", "Risque"], fournisseurs.map((f) => [h(f.nom), String(f.nombre), euros(f.total), String(f.constats.filter((c) => aTraiter(c.ex, c.k)).length), risque(f.risque)]), [1, 2, 3]) : "<p>Aucune anomalie chez les fournisseurs.</p>"}
<h2>9. Autres anomalies</h2>${autres || "<p>Aucune.</p>"}
<h2>10. Évolution sur plusieurs exercices</h2>${p.exercices.length > 1 ? `${tableau(["Poste", ...p.exercices.map(nomExercice), "Évolution"], [...p.postes.map((x) => [`${x.compte} ${h(x.nom)}`, ...x.cases.map((c) => (c.anormal ? `<b>${eurosRonds(c.montant ?? 0)} ▲</b>` : eurosRonds(c.montant ?? 0))), x.totale === null ? "" : ecart(x.totale)]), ["<b>Total</b>", ...p.total.map((c) => `<b>${eurosRonds(c.montant ?? 0)}</b>`), ""]], [...p.exercices.map((_, k) => k + 1), p.exercices.length + 1])}<p class="doux">▲ : hausse supérieure à la tolérance choisie.</p>` : "<p>Il faut au moins deux exercices.</p>"}${corrections(d, nomExercice)}
<h2>11. Justificatifs manquants</h2>${!avecDocs ? "<p>Aucune facture n'a été déposée pour cet exercice. Demandez l'ensemble des factures.</p>" : absentes.length ? tableau(["Date", "Pièce", "Fournisseur et objet", "Montant"], absentes.slice(0, 200).map((f) => [date(f.date), h(f.piece), `${h(f.tiers)}, ${h(f.ecritures[0].libelle)}`, euros(-f.montant)]), [3]) : "<p>Toutes les dépenses ont leur facture.</p>"}
<h2>12. Questions à poser au syndic</h2>${ouverts.length ? `<ol>${ouverts.slice(0, 25).map((k) => `<li><b>${h(k.titre)}.</b> ${h(k.action)}</li>`).join("")}</ol>${ouverts.length > 25 ? `<p class="doux">Et ${pluriel(ouverts.length - 25, "autre point, détaillé", "autres points, détaillés")} plus haut.</p>` : ""}` : "<p>Aucune question en suspens.</p>"}
<h2>13. Recommandations et points à contrôler</h2><ul>${i.domaines.filter((x) => x.note !== null && x.note < 65).map((x) => `<li>${h(x.nom)} : à redresser en priorité (${Math.round(x.note!)} sur 100).</li>`).join("")}${[...new Set(impossibles.map((c) => c.manque))].slice(0, 12).map((m) => `<li>${h(m)}</li>`).join("")}</ul>
<p class="doux" style="margin-top:28px">Ce rapport signale des points à vérifier à partir des documents importés. Une anomalie n'est pas une faute prouvée : le syndic peut la justifier. Les degrés de confiance sont des estimations. Textes officiels en vigueur au ${date(dateDroit)}. Ce document n'est pas un conseil juridique.</p>`);
}

/** Courrier qui demande une explication sur chaque anomalie encore ouverte. */
export function courrierHtml(d: Dossier, ex: Exercice, l: Constat[]): string {
  return page("Demande de justificatifs au syndic", `
<p>[Vos nom et adresse]</p><p style="margin-left:55%">${h(d.copro.syndic || "[Nom du syndic]")}<br>[Adresse du syndic]</p><p style="margin:24px 0">Le ${date(aujourdhui())}</p>
<p><b>Objet : demande de justificatifs sur les comptes de ${h(d.copro.nom)}, exercice du ${date(ex.debut)} au ${date(ex.fin)}</b></p><p>Madame, Monsieur,</p>
<p>L'examen des comptes de la copropriété appelle les questions suivantes. Merci de nous adresser une réponse et les pièces demandées.</p>
<ol>${l.map((k) => `<li><b>${h(k.titre)}.</b> ${h(k.detail)}${preuves(k)}<span class="doux">Texte applicable : ${k.refs.slice(0, 2).map(nomRef).map(h).join(" ; ")}.</span></li>`).join("")}</ol>
<p>Le conseil syndical peut prendre connaissance et copie de toute pièce se rapportant à la gestion de la copropriété (loi du 10 juillet 1965, article 21). Passé un mois, des pénalités de retard s'imputent sur la rémunération du syndic. Chaque copropriétaire peut aussi consulter les pièces justificatives entre la convocation et l'assemblée (article 18-1).</p>
<p>Nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.</p><p style="margin-top:40px">[Signature]</p>`);
}

/** Relance sur les demandes restées sans réponse au-delà d'un mois. */
export function relanceHtml(d: Dossier, ex: Exercice, l: Constat[], jour: string): string {
  return page("Relance au syndic", `
<p>[Vos nom et adresse]</p><p style="margin-left:55%">${h(d.copro.syndic || "[Nom du syndic]")}<br>[Adresse du syndic]</p><p style="margin:24px 0">Le ${date(jour)}</p>
<p><b>Objet : relance, demandes sans réponse sur les comptes de ${h(d.copro.nom)}, exercice du ${date(ex.debut)} au ${date(ex.fin)}</b></p><p>Madame, Monsieur,</p>
<p>Sauf erreur de notre part, les demandes suivantes restent sans réponse depuis plus de ${DELAI_REPONSE} jours.</p>
<table><tr><th>Demande</th><th>Adressée le</th><th class="d">Jours écoulés</th></tr>${l.map((k) => `<tr><td><b>${h(k.titre)}</b><br>${h(k.detail)}</td><td>${date(ex.suivis[k.id]?.demandeLe ?? "")}</td><td class="d">${attente(ex.suivis[k.id], jour) ?? ""}</td></tr>`).join("")}</table>
<p>Quand le conseil syndical demande une pièce, le syndic doit la transmettre dans le mois. Au-delà, des pénalités par jour de retard, fixées par décret, s'imputent sur sa rémunération forfaitaire (loi du 10 juillet 1965, article 21). À défaut, le président du conseil syndical peut saisir le président du tribunal judiciaire.</p>
<p>Merci de nous répondre et de joindre les pièces dès réception de ce courrier.</p>
<p>Nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.</p><p style="margin-top:40px">[Signature]</p>`);
}
