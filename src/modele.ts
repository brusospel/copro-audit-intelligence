export interface Ecriture { id: string; date: string; compte: string; nomCompte: string; journal: string; piece: string; libelle: string; tiers: string; debit: number; credit: number; /** Pièce dont la ligne a été lue. */ source?: string; /** Erreur de lecture rectifiée : valeurs lues à l'origine. */ lu?: Partial<Pick<Ecriture, "date" | "compte" | "piece" | "libelle" | "debit" | "credit">> }
/** Mouvement bancaire. montant > 0 : argent qui entre. solde : solde affiché après la ligne, s'il existe. */
export interface Mouvement { id: string; compteId: string; date: string; libelle: string; montant: number; solde: number | null; source?: string; lu?: Partial<Pick<Mouvement, "date" | "libelle" | "montant">> }
/** compte : début du numéro de compte comptable correspondant (512, 502…). */
export interface CompteBancaire { id: string; nom: string; type: "courant" | "travaux"; compte: string; ouverture: number | null; cloture: number | null }
export interface LigneBudget { id: string; compte: string; libelle: string; montant: number; precedent: number | null }
/** solde > 0 : le copropriétaire doit de l'argent. */
export interface Coproprietaire { id: string; nom: string; lots: string; tantiemes: number; appels: number | null; solde: number | null; batiment?: string }
/** Balance générale du syndic. solde > 0 : débiteur. */
export interface LigneBalance { id: string; compte: string; libelle: string; solde: number }

export type TypePiece = "grand-livre" | "balance" | "journal-achats" | "journal-banque" | "releve" | "facture" | "contrat" | "appel" | "decompte" | "pv" | "budget" | "autre";
export interface ChampsPiece { fournisseur?: string; siret?: string; iban?: string; numero?: string; date?: string; ttc?: number }
/** Copie d'un document importé. id : empreinte SHA-256 du fichier, dont l'original reste intact dans la base locale. */
export interface Piece { id: string; nom: string; type: TypePiece; taille: number; ajouteLe: string; exerciceId: string; texte: string; champs: ChampsPiece; /** Factures reliées à la main. */ factures: string[] }
/** Avis d'un copropriétaire, de 1 à 5 sur chaque question. Sans effet sur l'indice. */
export interface Avis { id: string; date: string; qui: string; notes: Record<string, number>; commentaire: string }
/** Résultat d'une analyse, gardé jour par jour. */
export interface Analyse { date: string; exerciceId: string; note: number | null; anomalies: number; enjeu: number }

export type Reponse = "oui" | "non" | "sans-objet";
export type Statut = "ouverte" | "demandee" | "justifiee" | "corrigee" | "confirmee";
/** demandeLe et reponduLe : dates de la demande au syndic et de sa réponse. */
export interface Suivi { statut: Statut; note: string; demandeLe?: string; reponduLe?: string; commentaires?: { date: string; texte: string }[] }
export interface LienManuel { banque: string[]; ecritures: string[] }

export interface Copropriete {
  nom: string; adresse: string; syndic: string; syndicType: "professionnel" | "benevole" | "cooperatif";
  lotsPrincipaux: number; tantiemes: number; anneeConstruction: number;
}
export interface Parametres {
  /** Forfait annuel TTC du contrat de syndic, en centimes. 0 = inconnu, comme pour les autres montants. */
  forfaitSyndic: number;
  /** Montants fixés en assemblée : mise en concurrence et consultation du conseil syndical. */
  seuilConcurrence: number; seuilConseil: number;
  /** Cotisation annuelle votée au fonds de travaux, et montant total du plan pluriannuel adopté. */
  cotisationTravaux: number; planTravaux: number;
  /** Tolérances en pourcentage, délai en jours. */
  toleranceBudget: number; toleranceAnnuelle: number; delaiBanque: number;
}
export interface Exercice {
  id: string; debut: string; fin: string;
  ecritures: Ecriture[]; comptesBancaires: CompteBancaire[]; mouvements: Mouvement[]; budget: LigneBudget[]; coproprietaires: Coproprietaire[];
  parametres: Parametres; reponses: Record<string, Reponse>; suivis: Record<string, Suivi>;
  /** Rapprochements faits à la main, et mouvements bancaires que l'utilisateur a séparés de leur écriture. */
  liens: LienManuel[]; delies: string[];
  /** Mouvements bancaires dont l'utilisateur a validé le rapprochement. */
  valides: string[]; balance: LigneBalance[];
}
/** Correction d'une écriture par l'utilisateur, gardée à part : l'écriture du syndic reste intacte. « ignorer » : proposition écartée. */
export interface Correction {
  exerciceId: string; ecritureId: string; nature: "annuler" | "modifier" | "ignorer"; motif: string; le: string;
  /** Exercice, compte et montant (débit moins crédit, en centimes) à retenir ; absents quand ils ne changent pas. */
  vers?: string; compte?: string; montant?: number;
}
export interface Dossier { id: string; copro: Copropriete; exercices: Exercice[]; exemple?: boolean; corrections?: Correction[]; pieces?: Piece[]; avis?: Avis[]; historique?: Analyse[] }
export interface Donnees { version: 1; theme: "auto" | "clair" | "sombre"; dossiers: Dossier[]; dossierId: string; exerciceId: string }

export const PARAMETRES: Parametres = { forfaitSyndic: 0, seuilConcurrence: 0, seuilConseil: 0, cotisationTravaux: 0, planTravaux: 0, toleranceBudget: 10, toleranceAnnuelle: 20, delaiBanque: 45 };
export const COPRO: Copropriete = { nom: "", adresse: "", syndic: "", syndicType: "professionnel", lotsPrincipaux: 0, tantiemes: 0, anneeConstruction: 0 };

export const donneesVides = (): Donnees => ({ version: 1, theme: "auto", dossiers: [], dossierId: "", exerciceId: "" });
export const nouvelExercice = (debut: string, fin: string, p: Partial<Exercice> = {}): Exercice => ({
  id: crypto.randomUUID(), debut, fin, ecritures: [], mouvements: [], budget: [], coproprietaires: [],
  comptesBancaires: [
    { id: "courant", nom: "Compte courant", type: "courant", compte: "512", ouverture: null, cloture: null },
    { id: "travaux", nom: "Fonds de travaux", type: "travaux", compte: "502", ouverture: null, cloture: null },
  ],
  parametres: { ...PARAMETRES }, reponses: {}, suivis: {}, liens: [], delies: [], valides: [], balance: [], ...p,
});

/** Vérifie une sauvegarde et complète ce qui manque. Lève une erreur claire si ce n'en est pas une. */
export function valider(x: unknown): Donnees {
  const d = x as Donnees;
  if (!d || typeof d !== "object" || !Array.isArray(d.dossiers)) throw new Error("Ce fichier n'est pas une sauvegarde de Copro Audit.");
  const jour = /^\d{4}-\d\d-\d\d$/;
  const dossiers = d.dossiers.map((o) => {
    if (!o?.id || !Array.isArray(o.exercices) || !o.exercices.length) throw new Error("Sauvegarde incomplète : un dossier n'a pas d'exercice.");
    return {
      ...o, copro: { ...COPRO, ...o.copro }, exercices: o.exercices.map((e) => {
        if (!e?.id || !jour.test(e.debut) || !jour.test(e.fin)) throw new Error("Sauvegarde incomplète : un exercice n'a pas de dates.");
        return { ...nouvelExercice(e.debut, e.fin), ...e, parametres: { ...PARAMETRES, ...e.parametres } };
      }),
    };
  });
  const dossier = dossiers.find((o) => o.id === d.dossierId) ?? dossiers[0];
  const exercice = dossier?.exercices.find((e) => e.id === d.exerciceId) ?? dossier?.exercices.at(-1);
  return { version: 1, theme: ["auto", "clair", "sombre"].includes(d.theme) ? d.theme : "auto", dossiers, dossierId: dossier?.id ?? "", exerciceId: exercice?.id ?? "" };
}

/** Empreinte courte et stable (cyrb53) : un même fichier réimporté garde ses identifiants, donc ses suivis. */
function empreinte(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** Deux lignes identiques d'un même fichier reçoivent des rangs différents : ce sont peut-être de vrais doublons. */
export function identifier<T extends { id: string }>(lignes: Omit<T, "id">[], prefixe: string): T[] {
  const rangs = new Map<string, number>();
  return lignes.map((l) => {
    const h = empreinte(JSON.stringify(Object.entries(l).filter(([k]) => k !== "solde").sort(([a], [b]) => (a < b ? -1 : 1))));
    const n = (rangs.get(h) ?? 0) + 1;
    rangs.set(h, n);
    return { ...l, id: `${prefixe}${h}-${n}` } as T;
  });
}
/** Ajoute sans reprendre les lignes déjà présentes (relevés qui se chevauchent, fichier importé deux fois). */
export function fusionner<T extends { id: string }>(avant: T[], ajout: T[]): T[] {
  const connus = new Set(avant.map((l) => l.id));
  return [...avant, ...ajout.filter((l) => !connus.has(l.id))];
}
