// Les pièces : reconnaître la nature d'un document, en tirer les informations utiles et le relier à sa facture.
import { jours, sansAccent } from "./format.ts";
import { lireDate, lireMontant } from "./lecture.ts";
import type { ChampsPiece, Dossier, Piece, TypePiece } from "./modele.ts";
import { cleTiers, mots, ressemblance, type Facture } from "./rapprochement.ts";

export const TYPES: [TypePiece, string][] = [
  ["facture", "Facture"], ["contrat", "Contrat"], ["releve", "Relevé bancaire"], ["grand-livre", "Grand livre"], ["balance", "Balance générale"], ["journal-achats", "Journal des achats"],
  ["journal-banque", "Journal de banque"], ["appel", "Appel de fonds"], ["decompte", "Décompte de charges"], ["pv", "Procès-verbal d'assemblée"], ["budget", "Budget prévisionnel"], ["autre", "Autre document"],
];
export const nomType = (t: TypePiece) => TYPES.find(([k]) => k === t)![1];
/** Documents lus comme des tableaux de comptes. Les autres sont rangés et servent de justificatifs. */
export const CHIFFRES = new Set<TypePiece>(["grand-livre", "balance", "journal-achats", "journal-banque", "releve", "budget", "decompte"]);

/** Titre (3 points), puis indices répétables dans le corps du texte (1 point chacun, 3 au plus). */
const SIGNES: [TypePiece, RegExp, RegExp][] = [
  ["pv", /proces.?verbal|compte rendu de l.assemblee/, /resolution|votent pour|abstention|majorite de l.article|president de seance|scrutateur/g],
  ["contrat", /\bcontrat\b|convention d.entretien|conditions particulieres/, /tacite reconduction|resiliation|le prestataire|le client|duree du contrat|revision du prix|preavis/g],
  ["appel", /appels? de (fonds|provisions?|charges)/, /a regler avant|echeance|quote.part|votre lot|coupon/g],
  ["decompte", /decompte (individuel |annuel )?(de |des )?charges|repartition (individuelle |annuelle )?des charges|(situation|liste|balance|soldes?) (des |de )?coproprietaires/, /tantieme|millieme|quote.part|regularisation|solde debiteur/g],
  ["balance", /balance (generale|des comptes|comptable)/, /solde debiteur|solde crediteur|mouvements?/g],
  ["journal-achats", /journal (des |d.)?achats/, /fournisseur|piece/g],
  ["journal-banque", /journal (de |des )?(banque|tresorerie)/, /\b512\b|reglement/g],
  ["grand-livre", /grand.?livre|(releve|etat|detail|liste) (general |generale )?des (depenses|charges)/, /total du compte|report|journal|\bpiece/g],
  ["releve", /releve (de |du )?(votre )?compte|releve bancaire|extrait de compte/, /ancien solde|nouveau solde|\bbic\b|vir sepa|prlv|date valeur|virement/g],
  ["budget", /budget previsionnel|compte de gestion/, /budget vote|a voter|exercice clos/g],
  ["facture", /\bfactures?\b|\binvoice\b|\bavoir n/, /\bttc\b|\btva\b|\bsiret\b|net a payer|montant ht|total ht|echeance|facture a/g],
];
export function classer(texte: string, nom: string): { type: TypePiece; sur: boolean } {
  const t = sansAccent(texte), tete = t.slice(0, 900), fichier = sansAccent(nom).replace(/[_.-]+/g, " ");
  const notes = SIGNES.map(([type, titre, corps]) => [type, (titre.test(tete) ? 3 : titre.test(t) ? 1 : 0) + (titre.test(fichier) ? 3 : 0) + Math.min(3, new Set(t.match(corps) ?? []).size)] as const).sort((a, b) => b[1] - a[1]);
  return notes[0][1] < 2 ? { type: "autre", sur: false } : { type: notes[0][0], sur: notes[0][1] >= 4 && notes[0][1] - notes[1][1] >= 1 };
}

/* ================= Identifiants */
/** Clé de Luhn des numéros SIREN et SIRET. */
export const luhn = (n: string) => [...n].reverse().reduce((s, c, i) => { const x = +c * (i % 2 ? 2 : 1); return s + (x > 9 ? x - 9 : x); }, 0) % 10 === 0;
const LONGUEURS: Record<string, number> = { FR: 27, MC: 27, DE: 22, BE: 16, ES: 24, IT: 27, LU: 20, NL: 18, PT: 25, GB: 22, CH: 21, IE: 22, AT: 20 };
export function ibanValide(s: string): boolean {
  if (LONGUEURS[s.slice(0, 2)] !== s.length) return false;
  let r = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) r = Number(`${r}${/\d/.test(c) ? c : c.charCodeAt(0) - 55}`) % 97;
  return r === 1;
}
export const ecrireIban = (s: string) => s.replace(/(.{4})(?=.)/g, "$1 ");
export const ecrireSiret = (s: string) => s.replace(/^(\d{3})(\d{3})(\d{3})(\d*)$/, (_, a, b, c, d) => [a, b, c, d].filter(Boolean).join(" "));

function trouverIban(t: string): string | undefined {
  for (const m of t.toUpperCase().matchAll(/\b([A-Z]{2})\d{2}/g)) {
    const l = LONGUEURS[m[1]];
    const s = l ? t.toUpperCase().slice(m.index, m.index + l * 2).replace(/[^A-Z0-9]/g, "").slice(0, l) : "";
    if (s && ibanValide(s)) return s;
  }
}
function trouverSiret(t: string): string | undefined {
  const l = [...t.matchAll(/(?<![\d])\d{3}[ .\u00a0]?\d{3}[ .\u00a0]?\d{3}[ .\u00a0]?\d{5}(?!\d)/g)].map((m) => m[0].replace(/\D/g, "")).filter(luhn);
  if (l[0]) return l[0];
  // À défaut, le SIREN : après « SIREN » ou « RCS », ou dans le numéro de TVA français.
  for (const m of sansAccent(t).matchAll(/(?:siren|rcs[a-z ]{0,30}|fr ?\d\d) ?:? ?(\d{3} ?\d{3} ?\d{3})(?!\d)/g)) { const s = m[1].replace(/\D/g, ""); if (luhn(s)) return s; }
}
const montants = (l: string) => [...l.matchAll(/(?<![\d,.])-?\d{1,3}(?:[ .\u00a0\u202f]\d{3})*[.,]\d{2}(?!\d)|(?<![\d,.])-?\d+[.,]\d{2}(?!\d)/g)].flatMap((m) => lireMontant(m[0]) ?? []);

/** Lit les informations d'une facture ou d'un contrat. connus : fournisseurs déjà présents dans les comptes ; exclus : syndic et copropriété. */
export function lireChamps(texte: string, connus: string[] = [], exclus: string[] = []): ChampsPiece {
  const lignes = texte.split("\n").map((l) => l.trim()).filter(Boolean), sans = lignes.map(sansAccent), c: ChampsPiece = {};
  c.siret = trouverSiret(texte); c.iban = trouverIban(texte);

  for (const l of sans) {
    const m = /(?:facture|avoir|fact\.?)\s*(?:n[°ºo]?\.?|num(?:ero)?|ref(?:erence)?|no)?\s*[:.#°]?\s*([a-z]{0,6}[-/ ]?\d[a-z0-9\-/_.]{1,22})/.exec(l) ?? /(?:n[°ºo]|numero|reference)\s*(?:de\s*)?(?:la\s*)?facture\s*[:.]?\s*([a-z0-9][a-z0-9\-/_.]{2,24})/.exec(l);
    const n = m?.[1].replace(/[.\-/]+$/, "").trim();
    if (n && /\d/.test(n) && !lireDate(n)) { c.numero = lignes[sans.indexOf(l)].slice(l.indexOf(n), l.indexOf(n) + n.length) || n.toUpperCase(); break; }
  }
  const DATE = /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}(?:er)? (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) \d{4}/;
  const dateDe = (l: string) => { const m = DATE.exec(l); return m ? lireDate(m[0].replace("er ", " ")) ?? undefined : undefined; };
  const datee = sans.find((l) => /date|le \d|emise?/.test(l) && !/echeance|avant le|valeur|intervention/.test(l) && dateDe(l)) ?? sans.find((l) => dateDe(l));
  c.date = datee && dateDe(datee);

  for (const r of [/net a payer|reste a payer/, /total\s*(?:general\s*)?ttc|montant\s*ttc/, /\bttc\b/, /\btotal\b/]) {
    const l = sans.flatMap((s, i) => (r.test(s) ? (montants(s).length ? montants(s) : montants(sans[i + 1] ?? "").slice(0, 1)) : []));
    if (l.length) { c.ttc = l.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)); break; }
  }
  const dits = new Set(mots(texte));
  const present = (nom: string) => { const m = mots(nom).filter((x) => !/^\d/.test(x)); return m.length ? m.filter((x) => dits.has(x)).length / m.length : 0; };
  const autre = (nom: string) => !exclus.some((e) => e && ressemblance(e, nom) >= 0.5);
  const notes = connus.filter((n) => present(n) >= 0.6).sort((a, b) => present(b) - present(a) || mots(b).length - mots(a).length);
  c.fournisseur = notes.find(autre) ?? notes[0] ?? lignes.slice(0, 8).find((l) => /[a-z]{3}/i.test(l) && l.length < 60 && !/facture|avoir|date|page|contrat|\d{5}|client|n°/i.test(l) && autre(l));
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
}

/* ================= Lien entre pièces et comptes */
const nu = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, "");
export const memeFournisseur = (a: string, b: string) => cleTiers(a) !== "" && (cleTiers(a) === cleTiers(b) || ressemblance(a, b) > 0.5);

/** Les justificatifs de chaque facture. Le choix de l'utilisateur passe d'abord, puis le numéro, puis fournisseur, montant et date. */
export function associer(factures: Facture[], pieces: Piece[]): Map<string, Piece[]> {
  const r = new Map<string, Piece[]>(), ajouter = (f: Facture, p: Piece) => r.set(f.id, [...(r.get(f.id) ?? []), p]);
  const parId = new Map(factures.map((f) => [f.id, f])), restantes: Piece[] = [];
  for (const p of pieces) {
    if (p.type !== "facture") continue;
    const choisies = p.factures.flatMap((i) => parId.get(i) ?? []);
    if (choisies.length) { choisies.forEach((f) => ajouter(f, p)); continue; }
    if (p.factures.length) continue;
    const { numero, ttc, fournisseur } = p.champs, n = numero ? nu(numero) : "";
    const l = n.length >= 3 ? factures.filter((f) => f.piece && nu(f.piece) === n && (!fournisseur || !cleTiers(f.tiers) || memeFournisseur(f.tiers, fournisseur) || ttc === -f.montant)) : [];
    if (l.length) l.forEach((f) => ajouter(f, p)); else restantes.push(p);
  }
  for (const p of restantes) {
    const { ttc, fournisseur, date } = p.champs;
    if (ttc === undefined || !fournisseur) continue;
    const f = factures.filter((x) => !r.has(x.id) && -x.montant === ttc && memeFournisseur(x.tiers, fournisseur) && (!date || Math.abs(jours(date, x.date)) <= 45)).sort((a, b) => (date ? Math.abs(jours(date, a.date)) - Math.abs(jours(date, b.date)) : 0))[0];
    if (f) ajouter(f, p);
  }
  return r;
}
export const piecesDe = (d: Dossier, exerciceId?: string) => (d.pieces ?? []).filter((p) => !exerciceId || p.exerciceId === exerciceId);

/** Empreinte du fichier : deux copies d'un même document n'en font qu'une. */
export async function empreinteFichier(o: Uint8Array<ArrayBuffer>): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", o))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
