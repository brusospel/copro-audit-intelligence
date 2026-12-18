# Copro Audit Intelligence

Audit des comptes de copropriété pour Windows 10 et 11 et macOS 11 ou plus récent. Application locale : Tauri 2 (Rust), React, SQLite.

Pour l'utiliser, lisez `docs/Guide d'utilisation.pdf`. Ce fichier s'adresse à qui veut modifier ou reconstruire l'application.

## Construire

Il faut Node.js 22.18 ou plus récent et Rust (MSVC).

    powershell -ExecutionPolicy Bypass -File build.ps1

Le script lance les tests, puis crée `installeur\Copro-Audit-Installation-VERSION.exe`. La version se change dans `src-tauri\tauri.conf.json`.

- Développer : `npm run tauri dev`
- Interface seule, dans un navigateur : `npm run dev`, puis http://localhost:1440. Rien n'y est conservé.
- Tests : `npm test`, et `cargo test` dans `src-tauri`

## Version macOS

Le `.dmg` (Mac Apple et Mac Intel) se fabrique sur GitHub : onglet Actions, « Version macOS », Run workflow. Le fichier est ensuite dans les artefacts du résultat. Sur un Mac, `npm run tauri build -- --target universal-apple-darwin --bundles dmg` donne le même résultat.

L'application n'est pas signée par Apple (cela demande un compte développeur payant, facultatif ici). Au premier lancement : clic droit sur l'application, Ouvrir, puis Ouvrir. Si macOS refuse encore, ouvrez Réglages Système, Confidentialité et sécurité, et cliquez sur « Ouvrir quand même » en bas de la page. Le PDF du rapport demande Google Chrome, Microsoft Edge ou Brave sur le Mac.

## Où se trouve quoi

| Sujet | Fichiers de `src/` |
|---|---|
| Lecture des fichiers | `fichiers.ts`, `pdf.ts`, `ocr.ts`, `classeur.ts` (.xlsx), `xls.ts`, `sections.ts` |
| Colonnes, montants, dates | `lecture.ts`, `format.ts` |
| Rangement par exercice | `importer.ts` |
| Factures et contrats | `pieces.ts` |
| Règles de contrôle | `controles.ts`, `doublons.ts`, `confiance.ts` |
| Banque | `rapprochement.ts`, `pointage.ts` |
| Fournisseurs, années | `fournisseurs.ts`, `pluriannuel.ts`, `comparaison.ts` |
| Corrections de l'utilisateur, posées par-dessus les comptes | `corrections.ts` |
| Erreurs de lecture rectifiées partout | `lectures.ts`, `Lecture.tsx` |
| Indice et satisfaction | `indice.ts`, `avis.ts` |
| Rapport, courrier, Excel | `rapport.ts`, `export.ts` |
| Données de démonstration | `demo.ts`, `exemple.ts` |
| Textes de loi | `droit.ts`, `droit.json` |
| Écrans | `main.tsx`, `Page*.tsx`, `Documents.tsx`, `Visionneuse.tsx`, `Scene.tsx` |

Côté Rust : `base.rs` (base SQLite, copies, sauvegardes) et `main.rs` (fichiers, PDF par Microsoft Edge).

Les montants sont des entiers, en centimes.

## Données

`%APPDATA%\fr.coproaudit.intelligence\copro-audit.db` contient les analyses, le journal et les documents. Le dossier `sauvegardes` garde une copie quotidienne des analyses, sans les documents. Rien n'est chiffré.

## Base juridique

`droit.json` vient de la base LEGI de la DILA (licence ouverte). Les encadrés « En clair » sont rédigés pour l'application. Pour la mettre à jour, téléchargez les archives depuis https://echanges.dila.gouv.fr/OPENDATA/LEGI/, puis lancez `python outils/extraire_droit.py DOSSIER`. Les tests signalent une référence disparue ou un seuil légal modifié.

## Limites

- Une lecture de scan peut se tromper ; l'écriture manuscrite n'est pas lue.
- Les clés de répartition particulières (ascenseur, chauffage) ne sont pas connues : la part d'un lot est calculée sur les tantièmes généraux.
- La confiance et l'indice sont des estimations propres à l'application.
- L'installeur n'est pas signé.
