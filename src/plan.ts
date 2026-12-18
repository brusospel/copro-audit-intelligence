// Nomenclature comptable des syndicats de copropriétaires (arrêté du 14 mars 2005, modifié).
export const PLAN: Record<string, string> = {
  "10": "Provisions, avances, subventions et emprunts", "102": "Provisions pour travaux décidés", "103": "Avances", "1031": "Avances de trésorerie",
  "1033": "Autres avances", "105": "Fonds de travaux", "106": "Provisions, travaux délégués au conseil syndical", "12": "Solde en attente sur travaux et opérations exceptionnelles",
  "13": "Subventions", "131": "Subventions accordées en instance de versement",
  "40": "Fournisseurs", "401": "Factures parvenues", "408": "Factures non parvenues", "409": "Fournisseurs débiteurs",
  "42": "Personnel", "421": "Rémunérations dues", "43": "Sécurité sociale et autres organismes", "431": "Sécurité sociale", "432": "Autres organismes sociaux",
  "44": "État et collectivités", "441": "Subventions à recevoir", "442": "Impôts et versements assimilés", "443": "Collectivités territoriales, aides",
  "45": "Collectivité des copropriétaires", "450": "Copropriétaires", "4501": "Copropriétaire, budget prévisionnel", "4502": "Copropriétaire, travaux et opérations exceptionnelles",
  "4503": "Copropriétaire, avances", "4504": "Copropriétaire, emprunts", "4505": "Copropriétaire, fonds de travaux", "459": "Copropriétaires, créances douteuses",
  "46": "Débiteurs et créditeurs divers", "461": "Débiteurs divers", "462": "Créditeurs divers",
  "47": "Compte d'attente", "471": "Attente, imputation débitrice", "472": "Attente, imputation créditrice",
  "48": "Comptes de régularisation", "486": "Charges payées d'avance", "487": "Produits encaissés d'avance",
  "49": "Dépréciation des comptes de tiers", "491": "Dépréciation, copropriétaires", "492": "Dépréciation, autres personnes",
  "50": "Fonds placés", "501": "Compte à terme", "502": "Autre compte", "51": "Banques ou fonds disponibles", "512": "Banques", "514": "Chèques postaux", "53": "Caisse",
  "60": "Achats de matières et fournitures", "601": "Eau", "602": "Électricité", "603": "Chauffage, énergie et combustibles", "604": "Produits d'entretien et petits équipements", "605": "Matériel", "606": "Fournitures",
  "61": "Services extérieurs", "611": "Nettoyage des locaux", "612": "Locations immobilières", "613": "Locations mobilières", "614": "Contrats de maintenance", "615": "Entretien et petites réparations", "616": "Primes d'assurances",
  "62": "Frais d'administration et honoraires", "621": "Rémunération du syndic", "6211": "Rémunération du syndic", "6212": "Débours", "6213": "Frais postaux", "622": "Autres honoraires du syndic", "6221": "Honoraires travaux", "6222": "Prestations particulières", "6223": "Autres honoraires",
  "623": "Tiers intervenants", "624": "Frais du conseil syndical",
  "63": "Impôts, taxes et versements assimilés", "632": "Taxe de balayage", "633": "Taxe foncière", "634": "Autres impôts et taxes",
  "64": "Frais de personnel", "641": "Salaires", "642": "Charges sociales", "643": "Taxe sur les salaires", "644": "Autres frais de personnel",
  "65": "Montant alloué au conseil syndical", "66": "Charges financières", "661": "Annuités d'emprunt", "662": "Autres charges financières et agios",
  "67": "Travaux et opérations exceptionnelles", "671": "Travaux décidés par l'assemblée", "672": "Travaux urgents", "673": "Études, diagnostics, consultations", "674": "Travaux délégués au conseil syndical", "677": "Créances irrécouvrables", "678": "Charges exceptionnelles",
  "68": "Dotations aux dépréciations sur créances douteuses",
  "70": "Appels de fonds", "701": "Provisions sur opérations courantes", "702": "Provisions sur travaux et opérations exceptionnelles", "703": "Avances", "704": "Remboursements d'annuités d'emprunts", "705": "Affectation du fonds de travaux", "706": "Provisions, délégation au conseil syndical",
  "71": "Autres produits", "711": "Subventions", "712": "Emprunts", "713": "Indemnités d'assurances", "714": "Produits divers", "716": "Produits financiers", "718": "Produits exceptionnels",
  "78": "Reprises de dépréciations sur créances douteuses",
};

/** « 450-1 » devient « 4501 », « 401 DUPONT » devient « 401DUPONT ». */
export const normaliserCompte = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");

/** Numéro du plan officiel le plus précis qui correspond au compte, ou "" s'il n'existe pas. */
export function compteOfficiel(compte: string): string {
  const chiffres = /^\d*/.exec(compte)![0];
  for (let n = Math.min(4, chiffres.length); n >= 2; n--) if (PLAN[chiffres.slice(0, n)]) return chiffres.slice(0, n);
  return "";
}
/** Poste de charge : compte officiel sur trois chiffres au plus (611, 622…). */
export const posteDe = (compte: string) => compteOfficiel(compte).slice(0, 3);
export const nomCompte = (compte: string) => PLAN[compteOfficiel(compte)] ?? "Compte hors nomenclature";
export const estCharge = (c: string) => c.startsWith("6");
/** Charges courantes : celles du budget prévisionnel. Travaux, dépréciations et annuités d'emprunt n'en font pas partie. */
export const estCourante = (c: string) => estCharge(c) && !/^(67|68|661)/.test(c);
export const estTresorerie = (c: string) => /^5[01]/.test(c);
