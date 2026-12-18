// Classeur Excel de l'audit : une feuille par sujet, prête à filtrer.
import { ecrireXlsx, type FeuilleXlsx } from "./classeur.ts";
import { confiance, direCertitude } from "./confiance.ts";
import { decrire, origineDe } from "./corrections.ts";
import { FAMILLES, GRAVITES, type Bilan } from "./controles.ts";
import type { Fiche } from "./fournisseurs.ts";
import type { Indice } from "./indice.ts";
import type { Dossier, Exercice } from "./modele.ts";
import { nomType } from "./pieces.ts";
import type { Pluriannuel } from "./pluriannuel.ts";
import { pointer } from "./pointage.ts";
import { STATUTS } from "./rapport.ts";

export function classeurAudit(d: Dossier, b: Bilan, i: Indice, l: Fiche[], p: Pluriannuel, nomExercice: (e: Exercice) => string): Uint8Array {
  const { ex } = b.ctx, feuilles: FeuilleXlsx[] = [], nomDoc = (id: string) => d.pieces?.find((x) => x.id === id)?.nom ?? [];
  const annees = p.exercices.map((e): [string, "euros", number] => [nomExercice(e), "euros", 15]);
  feuilles.push({
    nom: "Synthèse", colonnes: [["Critère", "texte", 40], ["Points obtenus", "nombre", 16], ["Points possibles", "nombre", 16], ["Contrôles faits", "nombre", 16], ["Contrôles prévus", "nombre", 16]],
    lignes: [...i.domaines.map((x) => [x.nom, x.points === null ? null : Math.round(x.points * 10) / 10, x.part, x.faits, x.total]), ["Indice sur 100 (un critère peu vérifié pèse moins)", i.note, 100, null, null]],
  });
  feuilles.push({
    nom: "Anomalies", colonnes: [["Niveau", "texte", 12], ["Certitude", "texte", 24], ["Confiance", "pourcent", 11], ["Domaine", "texte", 22], ["Anomalie", "texte", 52], ["Explication", "texte", 70], ["Somme en jeu", "euros", 15], ["À faire", "texte", 60],
      ["Pièces comptables", "texte", 24], ["Documents", "texte", 34], ["Suivi", "texte", 18], ["Demandé le", "date", 12], ["Réponse le", "date", 12], ["Commentaires", "texte", 40]],
    lignes: b.constats.map((k) => {
      const s = ex.suivis[k.id];
      return [GRAVITES.find(([g]) => g === k.gravite)![1], direCertitude(k), confiance(k) / 100, FAMILLES.find(([f]) => f === k.famille)![1], k.titre, k.detail, k.enjeu ?? null, k.action,
        [...new Set(k.ecritures.map((e) => e.piece).filter(Boolean))].slice(0, 20).join(", "), k.pieces.flatMap(nomDoc).slice(0, 20).join(", "), STATUTS.find(([x]) => x === (s?.statut ?? "ouverte"))![1], s?.demandeLe, s?.reponduLe, (s?.commentaires ?? []).map((c) => c.texte).join("\n")];
    }),
  });
  feuilles.push({
    nom: "Factures", colonnes: [["Date", "date", 12], ["Pièce", "texte", 18], ["Fournisseur", "texte", 28], ["Objet", "texte", 44], ["Compte", "texte", 10], ["Montant", "euros", 14], ["Payée le", "date", 12], ["Document", "texte", 32], ["Anomalies", "texte", 50]],
    lignes: pointer(b).factures.map((x) => [x.f.date, x.f.piece, x.f.tiers, x.f.ecritures[0].libelle, x.f.compte, -x.f.montant, x.lien?.banque[0]?.date, (b.ctx.justificatifs.get(x.f.id) ?? []).map((q) => q.nom).join(", "), x.constats.map((k) => k.titre).join("\n")]),
  });
  feuilles.push({
    nom: "Postes", colonnes: [["Compte", "texte", 10], ["Poste", "texte", 40], ["Budget", "euros", 14], ["Dépensé", "euros", 14], ["Écart", "euros", 14], ["Écart en %", "pourcent", 11], ["Exercice précédent", "euros", 18], ["Factures", "nombre", 10], ["Anomalies", "nombre", 11]],
    lignes: b.postes.map((x) => [x.compte, x.nom, x.budget, x.realise, x.budget === null ? null : x.realise - x.budget, x.budget ? x.realise / x.budget - 1 : null, x.precedent, x.factures.length, x.constats.filter((k) => k.gravite !== "info").length]),
  });
  const r = b.ctx.rapprochement;
  if (r) feuilles.push({
    nom: "Banque", colonnes: [["Date", "date", 12], ["Libellé du relevé", "texte", 52], ["Montant", "euros", 14], ["État", "texte", 18], ["Écriture comptable", "texte", 48], ["Écart", "euros", 12], ["Validé", "texte", 9]],
    lignes: [
      ...ex.mouvements.map((m) => { const x = r.parBanque.get(m.id); return [m.date, m.libelle, m.montant, !x ? "Non rapproché" : x.ecart ? "Anomalie" : "Rapproché", x?.unites.map((u) => u.ecritures[0].libelle).join(" ; "), x?.ecart || null, ex.valides.includes(m.id) ? "Oui" : ""]; }),
      ...r.unitesSeules.map((u) => [u.date, "Absent du relevé", u.montant, "Non rapproché", u.ecritures[0].libelle, null, ""]),
    ],
  });
  feuilles.push({
    nom: "Fournisseurs", colonnes: [["Fournisseur", "texte", 32], ["SIRET", "texte", 18], ["IBAN", "texte", 36], ["Contrat", "texte", 10], ["Factures", "nombre", 10], ["Total", "euros", 15], ["Anomalies", "nombre", 11], ...annees],
    lignes: l.map((f) => [f.nom, f.sirets.join(", "), f.ibans.map((x) => x.iban).join(", "), f.contrats.length ? "Oui" : "Non", f.nombre, f.total, f.constats.length, ...p.exercices.map((e) => f.annees.find((a) => a.ex.id === e.id)?.total ?? null)]),
  });
  if (p.exercices.length > 1) feuilles.push({
    nom: "Pluriannuel", colonnes: [["Compte", "texte", 10], ["Poste", "texte", 40], ...annees, ["Évolution totale", "pourcent", 16]],
    lignes: [...p.postes.map((x) => [x.compte, x.nom, ...x.cases.map((c) => c.montant), x.totale]), ["", "Total", ...p.total.map((c) => c.montant), null]],
  });
  const corrections = (d.corrections ?? []).filter((c) => c.nature !== "ignorer").flatMap((c) => origineDe(d, c) ?? []);
  if (corrections.length) feuilles.push({
    nom: "Corrections", colonnes: [["Exercice", "texte", 18], ["Date", "date", 12], ["Compte", "texte", 10], ["Pièce", "texte", 18], ["Fournisseur", "texte", 28], ["Libellé", "texte", 44], ["Montant du syndic", "euros", 17], ["Correction proposée", "texte", 50], ["Motif", "texte", 40]],
    lignes: corrections.map((o) => [nomExercice(o.ex), o.e.date, o.e.compte, o.e.piece, o.e.tiers, o.e.libelle, o.e.debit - o.e.credit, decrire(d, o, nomExercice), o.c!.motif]),
  });
  if (ex.coproprietaires.length) feuilles.push({
    nom: "Copropriétaires", colonnes: [["Nom", "texte", 30], ["Lots", "texte", 10], ["Bâtiment", "texte", 11], ["Tantièmes", "nombre", 12], ["Appelé", "euros", 14], ["Solde dû", "euros", 14]],
    lignes: ex.coproprietaires.map((c) => [c.nom, c.lots, c.batiment, c.tantiemes, c.appels, c.solde]),
  });
  if (d.pieces?.length) feuilles.push({
    nom: "Documents", colonnes: [["Document", "texte", 42], ["Type", "texte", 22], ["Exercice", "texte", 18], ["Fournisseur", "texte", 28], ["Numéro", "texte", 18], ["Date", "date", 12], ["Montant TTC", "euros", 14], ["SIRET", "texte", 18]],
    lignes: d.pieces.map((x) => { const e = d.exercices.find((y) => y.id === x.exerciceId); return [x.nom, nomType(x.type), e ? nomExercice(e) : "", x.champs.fournisseur, x.champs.numero, x.champs.date, x.champs.ttc, x.champs.siret]; }),
  });
  return ecrireXlsx(feuilles);
}
