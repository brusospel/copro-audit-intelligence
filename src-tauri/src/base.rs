//! Base de données locale : l'état du dossier, les pièces originales et le journal des actions.
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const FICHIER: &str = "copro-audit.db";
const COPIES: &str = "sauvegardes";
/// Copies quotidiennes gardées à côté de la base.
const NOMBRE_COPIES: usize = 30;

type Res<T> = Result<T, String>;
fn dire<E: std::fmt::Display>(quoi: &'static str) -> impl Fn(E) -> String {
    move |e| format!("{quoi} : {e}")
}

#[derive(Serialize, Debug)]
pub struct Charge {
    pub contenu: Option<String>,
    pub avertissement: Option<String>,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Action {
    pub date: String,
    pub texte: String,
}

pub struct Base {
    c: Connection,
    dossier: PathBuf,
    avertissement: Option<String>,
}

fn json_valide(t: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(t).is_ok()
}

fn ouvrir_fichier(chemin: &Path) -> rusqlite::Result<Connection> {
    let c = Connection::open(chemin)?;
    let etat: String = c.query_row("PRAGMA quick_check(1)", [], |l| l.get(0))?;
    if etat != "ok" {
        return Err(rusqlite::Error::InvalidQuery);
    }
    c.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
         CREATE TABLE IF NOT EXISTS etat (id INTEGER PRIMARY KEY CHECK (id = 1), contenu TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS pieces (id TEXT PRIMARY KEY, nom TEXT NOT NULL, octets BLOB NOT NULL, ajoutee TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
         CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, date TEXT NOT NULL DEFAULT (datetime('now', 'localtime')), texte TEXT NOT NULL);",
    )?;
    Ok(c)
}

impl Base {
    pub fn ouvrir(dossier: &Path) -> Res<Base> {
        fs::create_dir_all(dossier.join(COPIES)).map_err(dire("Dossier de données inaccessible"))?;
        let chemin = dossier.join(FICHIER);
        let (c, avertissement) = match ouvrir_fichier(&chemin) {
            Ok(c) => (c, None),
            Err(e) if matches!(e.sqlite_error_code(), Some(rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::CannotOpen | rusqlite::ErrorCode::ReadOnly | rusqlite::ErrorCode::DiskFull)) => {
                // La base n'est pas abîmée, seulement inaccessible : surtout ne pas la mettre de côté.
                return Err(format!("Base de données inaccessible : {e}"));
            }
            Err(_) => {
                // Une base abîmée est gardée de côté : rien n'est jamais effacé en silence.
                let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|x| x.as_secs()).unwrap_or(0);
                for suffixe in ["", "-wal", "-shm"] {
                    let f = dossier.join(format!("{FICHIER}{suffixe}"));
                    if f.exists() {
                        fs::rename(&f, dossier.join(format!("illisible-{t}-{FICHIER}{suffixe}"))).map_err(dire("Base abîmée, impossible à mettre de côté"))?;
                    }
                }
                let c = ouvrir_fichier(&chemin).map_err(dire("Base de données inaccessible"))?;
                let copie = copies(dossier).into_iter().rev().find_map(|f| fs::read_to_string(f).ok().filter(|t| json_valide(t)));
                let msg = if copie.is_some() {
                    "La base était abîmée. La dernière copie automatique a été rechargée ; les documents originaux sont à importer de nouveau."
                } else {
                    "La base était abîmée. Elle a été mise de côté et l'application repart à vide."
                };
                if let Some(t) = copie {
                    c.execute("INSERT INTO etat VALUES (1, ?1)", [t]).map_err(dire("Récupération impossible"))?;
                }
                (c, Some(msg.into()))
            }
        };
        Ok(Base { c, dossier: dossier.into(), avertissement })
    }

    pub fn charger(&self) -> Res<Charge> {
        Ok(Charge { contenu: self.etat()?, avertissement: self.avertissement.clone() })
    }
    fn etat(&self) -> Res<Option<String>> {
        self.c.query_row("SELECT contenu FROM etat", [], |l| l.get(0)).optional().map_err(dire("Lecture impossible"))
    }

    /// Enregistre l'état et, si l'utilisateur a fait quelque chose de notable, une ligne de journal.
    pub fn enregistrer(&mut self, contenu: &str, action: Option<&str>) -> Res<()> {
        if !json_valide(contenu) {
            return Err("Enregistrement refusé : données incomplètes.".into());
        }
        self.copie_du_jour()?;
        let t = self.c.transaction().map_err(dire("Enregistrement impossible"))?;
        t.execute("INSERT INTO etat VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET contenu = ?1", [contenu]).map_err(dire("Enregistrement impossible"))?;
        if let Some(a) = action.filter(|a| !a.trim().is_empty()) {
            t.execute("INSERT INTO journal (texte) VALUES (?1)", [a]).map_err(dire("Enregistrement impossible"))?;
        }
        t.commit().map_err(dire("Enregistrement impossible"))
    }
    /// Avant la première modification de la journée, l'état de la veille est copié dans un fichier lisible.
    fn copie_du_jour(&self) -> Res<()> {
        let jour: String = self.c.query_row("SELECT date('now', 'localtime')", [], |l| l.get(0)).map_err(dire("Copie impossible"))?;
        let f = self.dossier.join(COPIES).join(format!("{jour}.json"));
        if f.exists() {
            return Ok(());
        }
        let Some(etat) = self.etat()? else { return Ok(()) };
        fs::write(&f, etat).map_err(dire("Copie de sauvegarde impossible"))?;
        let l = copies(&self.dossier);
        for vieux in l.iter().take(l.len().saturating_sub(NOMBRE_COPIES)) {
            let _ = fs::remove_file(vieux);
        }
        Ok(())
    }
    pub fn journal(&self) -> Res<Vec<Action>> {
        let mut r = self.c.prepare("SELECT date, texte FROM journal ORDER BY id DESC LIMIT 500").map_err(dire("Journal illisible"))?;
        let l = r.query_map([], |l| Ok(Action { date: l.get(0)?, texte: l.get(1)? })).map_err(dire("Journal illisible"))?;
        l.collect::<Result<_, _>>().map_err(dire("Journal illisible"))
    }

    pub fn deposer(&self, id: &str, nom: &str, octets: &[u8]) -> Res<()> {
        if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Identifiant de document invalide.".into());
        }
        self.c.execute("INSERT OR IGNORE INTO pieces (id, nom, octets) VALUES (?1, ?2, ?3)", params![id, nom, octets]).map(|_| ()).map_err(dire("Document non enregistré"))
    }
    pub fn piece(&self, id: &str) -> Res<(String, Vec<u8>)> {
        self.c
            .query_row("SELECT nom, octets FROM pieces WHERE id = ?1", [id], |l| Ok((l.get(0)?, l.get(1)?)))
            .optional()
            .map_err(dire("Document illisible"))?
            .ok_or_else(|| "Ce document n'est plus dans la base. Importez-le de nouveau.".into())
    }
    /// Retire les documents dont plus aucun dossier ne parle.
    pub fn purger(&mut self, garder: &[String]) -> Res<usize> {
        let ids: Vec<String> = {
            let mut r = self.c.prepare("SELECT id FROM pieces").map_err(dire("Nettoyage impossible"))?;
            let l = r.query_map([], |l| l.get(0)).map_err(dire("Nettoyage impossible"))?;
            l.collect::<Result<_, _>>().map_err(dire("Nettoyage impossible"))?
        };
        let garder: std::collections::HashSet<&String> = garder.iter().collect();
        let t = self.c.transaction().map_err(dire("Nettoyage impossible"))?;
        let mut n = 0;
        for id in ids.iter().filter(|i| !garder.contains(i)) {
            n += t.execute("DELETE FROM pieces WHERE id = ?1", [id]).map_err(dire("Nettoyage impossible"))?;
        }
        t.commit().map_err(dire("Nettoyage impossible"))?;
        Ok(n)
    }

    /// Sauvegarde complète, documents compris, dans un seul fichier.
    pub fn sauvegarder(&self, chemin: &Path) -> Res<()> {
        // Écrite à côté puis renommée : une ancienne sauvegarde n'est remplacée que par une sauvegarde entière.
        let tmp = chemin.with_extension("copro-tmp");
        let _ = fs::remove_file(&tmp);
        self.c.execute("VACUUM INTO ?1", [tmp.to_string_lossy()]).map_err(dire("Sauvegarde impossible"))?;
        fs::rename(&tmp, chemin).map_err(dire("Sauvegarde impossible"))
    }
    /// Lit une sauvegarde : ses documents rejoignent la base, son état est rendu pour confirmation.
    pub fn lire_sauvegarde(&mut self, chemin: &Path) -> Res<String> {
        if chemin.extension().is_some_and(|e| e.eq_ignore_ascii_case("json")) {
            return fs::read_to_string(chemin).ok().filter(|t| json_valide(t)).ok_or_else(|| "Cette copie est illisible.".into());
        }
        let faux = |_| "Ce fichier n'est pas une sauvegarde de Copro Audit.".to_string();
        let s = Connection::open_with_flags(chemin, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(faux)?;
        let etat: String = s.query_row("SELECT contenu FROM etat", [], |l| l.get(0)).map_err(faux)?;
        if !json_valide(&etat) {
            return Err("Cette sauvegarde est abîmée.".into());
        }
        let t = self.c.transaction().map_err(dire("Restauration impossible"))?;
        {
            let mut r = s.prepare("SELECT id, nom, octets FROM pieces").map_err(faux)?;
            let mut l = r.query([]).map_err(faux)?;
            while let Some(x) = l.next().map_err(dire("Restauration impossible"))? {
                let (id, nom, octets): (String, String, Vec<u8>) = (|| Ok::<_, rusqlite::Error>((x.get(0)?, x.get(1)?, x.get(2)?)))().map_err(dire("Restauration impossible"))?;
                t.execute("INSERT OR IGNORE INTO pieces (id, nom, octets) VALUES (?1, ?2, ?3)", params![id, nom, octets]).map_err(dire("Restauration impossible"))?;
            }
        }
        t.commit().map_err(dire("Restauration impossible"))?;
        Ok(etat)
    }
}

/// Copies quotidiennes, de la plus ancienne à la plus récente.
fn copies(dossier: &Path) -> Vec<PathBuf> {
    let mut l: Vec<PathBuf> = fs::read_dir(dossier.join(COPIES)).into_iter().flatten().flatten().map(|f| f.path()).filter(|f| f.extension().is_some_and(|e| e == "json")).collect();
    l.sort();
    l
}

#[cfg(test)]
mod tests {
    use super::*;
    fn bac(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("copro-audit-test-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const B: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    #[test]
    fn aller_retour_et_journal() {
        let d = bac("ar");
        let mut b = Base::ouvrir(&d).unwrap();
        assert!(b.charger().unwrap().contenu.is_none());
        b.enregistrer(r#"{"a":1}"#, None).unwrap();
        b.enregistrer(r#"{"a":2}"#, Some("Import")).unwrap();
        assert!(b.enregistrer("{casse", None).is_err());
        drop(b);
        let b = Base::ouvrir(&d).unwrap();
        assert_eq!(b.charger().unwrap().contenu.unwrap(), r#"{"a":2}"#);
        assert_eq!(b.journal().unwrap()[0].texte, "Import");
        assert_eq!(fs::read_to_string(&copies(&d)[0]).unwrap(), r#"{"a":1}"#);
        drop(b);
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn pieces_gardees_a_l_identique() {
        let d = bac("pieces");
        let mut b = Base::ouvrir(&d).unwrap();
        let o: Vec<u8> = (0..=255).collect();
        b.deposer(A, "facture.pdf", &o).unwrap();
        b.deposer(A, "copie.pdf", b"autre").unwrap();
        b.deposer(B, "b.pdf", b"b").unwrap();
        assert!(b.deposer("../x", "x", b"x").is_err());
        assert_eq!(b.piece(A).unwrap(), ("facture.pdf".into(), o));
        assert_eq!(b.purger(&[A.into()]).unwrap(), 1);
        assert!(b.piece(B).is_err());
        drop(b);
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn sauvegarde_complete_et_restauration() {
        let d = bac("sauve");
        let mut b = Base::ouvrir(&d.join("un")).unwrap();
        b.enregistrer(r#"{"a":1}"#, None).unwrap();
        b.deposer(A, "f.pdf", b"contenu").unwrap();
        let f = d.join("s.copro");
        b.sauvegarder(&f).unwrap();
        b.sauvegarder(&f).unwrap();
        let mut c = Base::ouvrir(&d.join("deux")).unwrap();
        assert_eq!(c.lire_sauvegarde(&f).unwrap(), r#"{"a":1}"#);
        assert_eq!(c.piece(A).unwrap().1, b"contenu");
        fs::write(d.join("faux.copro"), "rien").unwrap();
        assert!(c.lire_sauvegarde(&d.join("faux.copro")).is_err());
        drop((b, c));
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn base_abimee_mise_de_cote() {
        let d = bac("abime");
        let mut b = Base::ouvrir(&d).unwrap();
        b.enregistrer(r#"{"a":1}"#, None).unwrap();
        b.enregistrer(r#"{"a":2}"#, None).unwrap();
        drop(b);
        fs::write(d.join(FICHIER), vec![7u8; 9000]).unwrap();
        let b = Base::ouvrir(&d).unwrap();
        let c = b.charger().unwrap();
        assert_eq!(c.contenu.unwrap(), r#"{"a":1}"#);
        assert!(c.avertissement.is_some());
        assert!(fs::read_dir(&d).unwrap().flatten().any(|f| f.file_name().to_string_lossy().starts_with("illisible-")));
        drop(b);
        fs::remove_dir_all(d).unwrap();
    }
}
