// Accès à la base juridique (droit.json, extraite de la base LEGI officielle par outils/extraire_droit.py).
import { sansAccent } from "./format.ts";

export interface Article { pre: string; num: string; id: string; debut: string; section: string; texte: string }
export interface Droit { date: string; textes: Record<string, string>; articles: Article[] }
let base: Promise<Droit> | null = null;
export const chargerDroit = (): Promise<Droit> => (base ??= import("./droit.json").then((m) => m.default as unknown as Droit));

export const refDe = (a: Article) => `${a.pre}-${a.num}`;
const COURTS: Record<string, string> = {
  L65: "Loi du 10 juillet 1965", D67: "Décret du 17 mars 1967", D05: "Décret comptable du 14 mars 2005", A05: "Arrêté comptable du 14 mars 2005",
  D19: "Décret du 23 mai 2019", D20: "Décret du 21 février 2020", D15: "Décret du 26 mars 2015", CCH: "Code de la construction et de l'habitation",
};
export const TEXTES = Object.entries(COURTS);
const couper = (ref: string) => { const i = ref.indexOf("-"); return [ref.slice(0, i), ref.slice(i + 1)]; };
export const numeroArticle = (num: string) => (num.startsWith("Annexe") ? num.toLowerCase() : `article ${num}`);
export const nomRef = (ref: string) => { const [p, n] = couper(ref); return `${COURTS[p]}, ${numeroArticle(n)}`; };
export const adresse = (a: Article) => `https://www.legifrance.gouv.fr/${a.pre === "CCH" ? "codes" : "loda"}/article_lc/${a.id}`;

/** Explications en langage courant des articles les plus utiles. Elles ne remplacent pas le texte officiel affiché dessous. */
export const EN_CLAIR: Record<string, string> = {
  "L65-10": "Chaque copropriétaire paie les charges générales selon ses tantièmes, et les charges d'équipement selon l'utilité pour son lot.",
  "L65-10-1": "Les frais de recouvrement à partir de la mise en demeure, et l'état daté en cas de vente, sont payés par le seul copropriétaire concerné.",
  "L65-14-1": "L'assemblée vote chaque année un budget, dans les six mois après la clôture. Chaque trimestre, les copropriétaires en versent un quart, sauf autre décision. Les travaux sont votés à part.",
  "L65-14-2": "Dans les immeubles d'habitation de plus de quinze ans, un projet de plan pluriannuel de travaux est obligatoire. Il est refait tous les dix ans.",
  "L65-14-2-1": "Après dix ans, un fonds de travaux est obligatoire. Cotisation minimale : 5 % du budget, et au moins 2,5 % des travaux du plan s'il est adopté. Ce fonds ne peut payer que des travaux ou études prévus par la loi.",
  "L65-14-3": "Les comptes suivent des règles propres aux copropriétés. Une dépense est inscrite dès qu'elle est engagée, même si elle n'est pas encore payée.",
  "L65-18": "Les missions du syndic. Il ouvre un compte bancaire au nom du syndicat et un autre pour le fonds de travaux, transmet les relevés au conseil syndical, et ne peut pas avancer d'argent à la copropriété.",
  "L65-18-1": "Entre la convocation et l'assemblée, tout copropriétaire peut consulter les factures et les contrats.",
  "L65-18-1 A": "Le syndic est payé au forfait. Les suppléments sont limités à une liste officielle. Les honoraires sur travaux sont votés avec les travaux, en pourcentage dégressif du montant hors taxes.",
  "L65-18-2": "En cas de changement, l'ancien syndic remet la trésorerie et les références bancaires sous quinze jours, les archives sous un mois et les comptes arrêtés dans les deux mois suivants.",
  "L65-19-2": "Si un copropriétaire ne paie pas trente jours après une mise en demeure, toutes les provisions de l'année deviennent exigibles.",
  "L65-21": "Le conseil syndical contrôle le syndic et peut obtenir copie de tout document. L'assemblée fixe les montants à partir desquels son avis et la mise en concurrence sont obligatoires.",
  "L65-29-1 A": "À 25 % d'impayés à la clôture (15 % au-delà de 200 lots), ou sans vote des comptes depuis deux ans, un mandataire ad hoc peut être désigné par le juge.",
  "L65-42": "Une dette de charges se prescrit par cinq ans. Une décision d'assemblée se conteste dans les deux mois qui suivent la notification du procès-verbal.",
  "L65-9-1": "Le syndicat des copropriétaires, comme chaque copropriétaire, doit être assuré en responsabilité civile.",
  "L65-8-2": "Le syndic tient une fiche synthétique de la copropriété, mise à jour chaque année.",
  "D67-11": "La liste des documents à joindre à la convocation. Sans l'état financier et le compte de gestion, le vote des comptes n'est pas valable.",
  "D67-19-2": "Mettre en concurrence, c'est demander plusieurs devis ou faire évaluer un descriptif par plusieurs entreprises.",
  "D67-35": "Les sommes que le syndic peut réclamer. La réserve de trésorerie est limitée à un sixième du budget.",
  "D67-36": "Les sommes impayées portent intérêt au taux légal à partir de la mise en demeure.",
  "D67-39": "Tout contrat entre la copropriété et le syndic, ses proches ou une société liée doit être autorisé par l'assemblée.",
  "D67-43": "Le budget couvre douze mois et se vote avant le début de l'exercice.",
  "D67-44": "Les dépenses qui ne sont pas dans le budget annuel : travaux hors maintenance, améliorations, études et diagnostics.",
  "D67-45": "Ce qui compte comme maintenance : entretien courant, menues réparations et vérifications obligatoires.",
  "D67-45-1": "Les charges sont définitives, les provisions sont en attente de régularisation, les avances sont remboursables.",
  "D67-Annexe 1": "Le contrat type que tout syndic professionnel doit suivre, avec la liste de ce qui est inclus dans le forfait.",
  "D67-Annexe 2": "La liste limitative des prestations que le syndic peut facturer en plus du forfait.",
  "D05-2": "Chaque charge et chaque produit est rattaché à l'exercice qu'il concerne, payé ou non.",
  "D05-6": "Chaque écriture s'appuie sur une pièce justificative originale et datée, conservée dix ans.",
  "D05-8": "Les documents de fin d'année : état financier, compte de gestion et état des travaux, présentés selon cinq annexes.",
  "A05-1": "La comptabilité est en partie double : le total des débits est toujours égal au total des crédits.",
  "A05-4": "Le libellé d'une écriture doit permettre de retrouver la facture.",
  "A05-5": "Une erreur se corrige par une écriture contraire, jamais par un effacement.",
  "A05-7": "La liste officielle des comptes d'une copropriété.",
  "A05-8": "Seuls les comptes de cette liste peuvent être utilisés. Ils peuvent être subdivisés.",
  "A05-10": "Le mode d'emploi de chaque compte. Le compte 105 reçoit le fonds de travaux et n'est débité que par une affectation (compte 705). Le compte d'attente 47 doit être soldé à la clôture ou justifié ligne à ligne.",
  "D20-1": "L'état daté ne peut pas être facturé plus de 380 € TTC.",
  "D19-1": "Les documents que le syndic professionnel met en ligne pour tous les copropriétaires.",
  "D19-3": "Les documents mis en ligne pour le conseil syndical, dont les relevés bancaires et les balances.",
  "CCH-L711-2": "Les informations que la copropriété déclare au registre national et tient à jour.",
  "CCH-L711-6": "Sans immatriculation à jour, le syndic s'expose à une astreinte et la copropriété perd l'accès aux subventions.",
};
export const THEMES: [string, string[]][] = [
  ["Budget et comptes", ["L65-14-1", "L65-14-3", "D67-43", "D67-44", "D67-45", "D05-2", "D05-6", "D05-8", "A05-1", "A05-4", "A05-7", "A05-10"]],
  ["Banque et trésorerie", ["L65-18", "D67-35", "D67-45-1", "D19-3"]],
  ["Syndic et honoraires", ["L65-18-1 A", "L65-10-1", "D20-1", "D67-39", "L65-18-2", "D67-Annexe 1", "D67-Annexe 2"]],
  ["Contrôle et accès aux documents", ["L65-21", "L65-18-1", "D67-11", "D67-19-2", "D19-1", "L65-8-2"]],
  ["Travaux", ["L65-14-2", "L65-14-2-1"]],
  ["Charges et impayés", ["L65-10", "L65-19-2", "L65-29-1 A", "D67-36", "L65-42"]],
  ["Assurance et registre", ["L65-9-1", "CCH-L711-2", "CCH-L711-6"]],
];

/** Tous les mots doivent être présents. Un numéro d'article exact, puis les articles expliqués, passent d'abord. */
export function chercher(d: Droit, recherche: string, texte: string): Article[] {
  const q = sansAccent(recherche).split(/\s+/).filter((m) => m && !/^(art\.?|article|l[ae]s?|d[eu]s?|et|un|une)$/.test(m));
  const note = (a: Article) => {
    if (!q.length) return 1;
    const num = sansAccent(a.num), ref = refDe(a), clair = sansAccent(EN_CLAIR[ref] ?? ""), corps = sansAccent(`${a.texte} ${a.section} ${COURTS[a.pre]} `) + clair + " " + num;
    if (!q.every((m) => corps.includes(m))) return 0;
    return 1 + (q.join(" ") === num ? 100 : 0) + (clair ? 5 : 0) + (q.every((m) => clair.includes(m)) ? 20 : 0);
  };
  return d.articles.filter((a) => !texte || a.pre === texte).map((a) => ({ a, n: note(a) })).filter((x) => x.n).sort((x, y) => (q.length ? y.n - x.n : 0)).map((x) => x.a);
}
