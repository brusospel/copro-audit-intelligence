// Pas de console en release sous Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod base;

use base::{Action, Base, Charge};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::fs;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State, Url};
use tauri_plugin_dialog::DialogExt;

/// La base, ou la raison pour laquelle elle n'a pas pu s'ouvrir.
struct Donnees(Mutex<Result<Base, String>>);
fn verrou<'a>(d: &'a State<Donnees>) -> Result<MutexGuard<'a, Result<Base, String>>, String> {
    d.0.lock().map_err(|_| "La base de données ne répond plus. Relancez l'application.".to_string())
}
fn avec<T>(d: &State<Donnees>, f: impl FnOnce(&mut Base) -> Result<T, String>) -> Result<T, String> {
    f(verrou(d)?.as_mut().map_err(|e| e.clone())?)
}

#[tauri::command]
fn charger(d: State<Donnees>) -> Result<Charge, String> {
    avec(&d, |b| b.charger())
}
#[tauri::command]
fn enregistrer(d: State<Donnees>, contenu: String, action: Option<String>) -> Result<(), String> {
    avec(&d, |b| b.enregistrer(&contenu, action.as_deref()))
}
#[tauri::command]
fn journal(d: State<Donnees>) -> Result<Vec<Action>, String> {
    avec(&d, |b| b.journal())
}
#[tauri::command]
async fn deposer_piece(d: State<'_, Donnees>, id: String, nom: String, octets: String) -> Result<(), String> {
    let o = STANDARD.decode(octets).map_err(|e| e.to_string())?;
    avec(&d, |b| b.deposer(&id, &nom, &o))
}
#[tauri::command]
async fn lire_piece(d: State<'_, Donnees>, id: String) -> Result<tauri::ipc::Response, String> {
    avec(&d, |b| b.piece(&id)).map(|(_, o)| tauri::ipc::Response::new(o))
}
#[tauri::command]
fn purger_pieces(d: State<Donnees>, garder: Vec<String>) -> Result<usize, String> {
    avec(&d, |b| b.purger(&garder))
}

/// Seuls ces documents s'ouvrent : un programme déguisé en pièce ne peut pas être lancé d'ici.
const OUVRABLES: [&str; 15] = ["pdf", "png", "jpg", "jpeg", "webp", "bmp", "gif", "xlsx", "xls", "csv", "txt", "tsv", "ofx", "qif", "xlsm"];
fn extension_sure(nom: &str) -> Option<String> {
    Path::new(nom).extension().map(|e| e.to_string_lossy().to_lowercase()).filter(|e| OUVRABLES.contains(&e.as_str()))
}
/// Ouvre une copie temporaire, en lecture seule, dans le logiciel habituel. L'original reste dans la base.
#[tauri::command]
async fn ouvrir_piece(app: AppHandle, d: State<'_, Donnees>, id: String) -> Result<(), String> {
    let (nom, octets) = avec(&d, |b| b.piece(&id))?;
    let ext = extension_sure(&nom).filter(|e| e != "xlsm").ok_or("Ce type de document ne peut pas être ouvert d'ici.")?;
    let base: String = Path::new(&nom).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default().chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { '_' }).take(80).collect();
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("consultation").join(&id[..12]);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let chemin = dir.join(format!("{base}.{ext}"));
    if !chemin.exists() {
        fs::write(&chemin, octets).map_err(|e| format!("Copie impossible : {e}"))?;
        if let Ok(m) = fs::metadata(&chemin) {
            let mut p = m.permissions();
            p.set_readonly(true);
            let _ = fs::set_permissions(&chemin, p);
        }
    }
    tauri_plugin_opener::open_path(&chemin, None::<&str>).map_err(|e| e.to_string())
}

/// Retire les copies de consultation. Elles sont en lecture seule : il faut lever ce verrou d'abord.
fn vider_consultation(dir: &Path) {
    for sous in fs::read_dir(dir).into_iter().flatten().flatten() {
        for f in fs::read_dir(sous.path()).into_iter().flatten().flatten() {
            if let Ok(m) = f.metadata() {
                let mut p = m.permissions();
                #[allow(clippy::permissions_set_readonly_false)]
                p.set_readonly(false);
                let _ = fs::set_permissions(f.path(), p);
            }
        }
    }
    let _ = fs::remove_dir_all(dir);
}

fn demander(app: &AppHandle, nom: &str, extension: &str) -> Result<Option<PathBuf>, String> {
    app.dialog().file().set_file_name(nom).add_filter(extension.to_uppercase(), &[extension]).blocking_save_file().map(|c| c.into_path().map_err(|e| e.to_string())).transpose()
}
/// Demande où enregistrer, écrit, puis ouvre le fichier. Rien si l'utilisateur annule.
#[tauri::command]
async fn exporter(app: AppHandle, nom: String, extension: String, octets: String) -> Result<Option<String>, String> {
    let o = STANDARD.decode(octets).map_err(|e| e.to_string())?;
    let Some(chemin) = demander(&app, &nom, &extension)? else { return Ok(None) };
    fs::write(&chemin, o).map_err(|e| format!("Export impossible : {e}"))?;
    let _ = tauri_plugin_opener::open_path(&chemin, None::<&str>);
    Ok(Some(chemin.display().to_string()))
}

/// Windows : Edge, présent sur Windows 10 et 11.
#[cfg(windows)]
fn navigateur() -> Option<PathBuf> {
    ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"].iter().filter_map(|v| std::env::var_os(v)).map(|d| PathBuf::from(d).join(r"Microsoft\Edge\Application\msedge.exe")).find(|f| f.exists())
}
/// macOS : Edge, Chrome, Brave ou Chromium, s'il y en a un dans Applications.
#[cfg(target_os = "macos")]
fn navigateur() -> Option<PathBuf> {
    let mut dossiers = vec![PathBuf::from("/Applications")];
    if let Some(h) = std::env::var_os("HOME") {
        dossiers.push(PathBuf::from(h).join("Applications"));
    }
    ["Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Google Chrome.app/Contents/MacOS/Google Chrome", "Brave Browser.app/Contents/MacOS/Brave Browser", "Chromium.app/Contents/MacOS/Chromium"]
        .iter()
        .flat_map(|a| dossiers.iter().map(move |d| d.join(a)))
        .find(|f| f.exists())
}
#[cfg(not(any(windows, target_os = "macos")))]
fn navigateur() -> Option<PathBuf> {
    None
}
/// Imprime la page en PDF avec un navigateur Chromium, sans fenêtre ni connexion.
fn imprimer(html: &str, sortie: &Path, travail: &Path) -> Result<(), String> {
    let navigateur = navigateur().ok_or(if cfg!(windows) { "Microsoft Edge est introuvable : il sert à fabriquer le PDF." } else { "Aucun navigateur trouvé pour fabriquer le PDF. Installez Google Chrome ou Microsoft Edge (gratuits), puis réessayez." })?;
    let _ = fs::remove_dir_all(travail);
    fs::create_dir_all(travail).map_err(|e| e.to_string())?;
    let (source, pdf) = (travail.join("rapport.html"), travail.join("rapport.pdf"));
    fs::write(&source, html).map_err(|e| e.to_string())?;
    let mut commande = Command::new(navigateur);
    commande
        .args(["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--no-pdf-header-footer"])
        .arg(format!("--user-data-dir={}", travail.join("profil").display()))
        .arg(format!("--print-to-pdf={}", pdf.display()))
        .arg(Url::from_file_path(&source).map_err(|_| "Chemin invalide")?.as_str());
    #[cfg(windows)]
    commande.creation_flags(0x0800_0000);
    let mut p = commande.spawn().map_err(|e| format!("PDF impossible : {e}"))?;
    let debut = Instant::now();
    while p.try_wait().map_err(|e| e.to_string())?.is_none() {
        if debut.elapsed() > Duration::from_secs(90) {
            let _ = p.kill();
            return Err("La fabrication du PDF a pris trop de temps.".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if !fs::read(&pdf).is_ok_and(|o| o.starts_with(b"%PDF")) {
        return Err("Le PDF n'a pas pu être fabriqué.".into());
    }
    fs::copy(&pdf, sortie).map_err(|e| format!("Export impossible : {e}"))?;
    let _ = fs::remove_dir_all(travail);
    Ok(())
}
#[tauri::command]
async fn exporter_pdf(app: AppHandle, nom: String, html: String) -> Result<Option<String>, String> {
    let travail = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("impression");
    let Some(chemin) = demander(&app, &nom, "pdf")? else { return Ok(None) };
    imprimer(&html, &chemin, &travail)?;
    let _ = tauri_plugin_opener::open_path(&chemin, None::<&str>);
    Ok(Some(chemin.display().to_string()))
}

#[tauri::command]
async fn sauvegarder(app: AppHandle, d: State<'_, Donnees>, nom: String) -> Result<Option<String>, String> {
    let Some(chemin) = demander(&app, &nom, "copro")? else { return Ok(None) };
    avec(&d, |b| b.sauvegarder(&chemin))?;
    Ok(Some(chemin.display().to_string()))
}
#[tauri::command]
async fn restaurer(app: AppHandle, d: State<'_, Donnees>) -> Result<Option<String>, String> {
    let Some(choix) = app.dialog().file().add_filter("Sauvegarde Copro Audit", &["copro", "json"]).blocking_pick_file() else { return Ok(None) };
    let chemin = choix.into_path().map_err(|e| e.to_string())?;
    avec(&d, |b| b.lire_sauvegarde(&chemin)).map(Some)
}

/// Ouvre un texte officiel ou l'annuaire des entreprises. Aucune autre adresse n'est acceptée.
#[tauri::command]
fn ouvrir_site(adresse: String) -> Result<(), String> {
    if !["https://www.legifrance.gouv.fr/", "https://annuaire-entreprises.data.gouv.fr/"].iter().any(|s| adresse.starts_with(s)) {
        return Err("Adresse refusée.".into());
    }
    tauri_plugin_opener::open_url(adresse, None::<&str>).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        // Une seule fenêtre à la fois : deux instances s'écraseraient leurs données.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(f) = app.get_webview_window("main") {
                let _ = f.unminimize();
                let _ = f.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let base = app.path().app_data_dir().map_err(|e| e.to_string()).and_then(|d| Base::ouvrir(&d));
            app.manage(Donnees(Mutex::new(base)));
            // Les copies ouvertes lors de la session précédente ne traînent pas sur le disque.
            if let Ok(d) = app.path().app_cache_dir() {
                vider_consultation(&d.join("consultation"));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![charger, enregistrer, journal, deposer_piece, lire_piece, purger_pieces, ouvrir_piece, exporter, exporter_pdf, sauvegarder, restaurer, ouvrir_site])
        .run(tauri::generate_context!())
        .expect("échec du lancement de Copro Audit Intelligence");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn la_consultation_est_videe_meme_en_lecture_seule() {
        let d = std::env::temp_dir().join(format!("copro-consultation-{}", std::process::id()));
        fs::create_dir_all(d.join("a")).unwrap();
        let f = d.join("a").join("x.pdf");
        fs::write(&f, b"x").unwrap();
        let mut p = fs::metadata(&f).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&f, p).unwrap();
        vider_consultation(&d);
        assert!(!d.exists());
    }
    #[test]
    fn seuls_les_documents_s_ouvrent() {
        assert_eq!(extension_sure("Facture.PDF").as_deref(), Some("pdf"));
        for n in ["x.exe", "x.pdf.exe", "x.lnk", "x", "x.html", "x.js"] {
            assert!(extension_sure(n).is_none(), "{n}");
        }
    }
    #[test]
    fn pdf_fabrique_par_edge() {
        let d = std::env::temp_dir().join(format!("copro audit é {}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let sortie = d.join("r.pdf");
        imprimer("<!doctype html><meta charset=utf-8><h1>Été 12,50 €</h1>", &sortie, &d.join("travail")).unwrap();
        assert!(fs::metadata(&sortie).unwrap().len() > 1000);
        fs::remove_dir_all(d).unwrap();
    }
}
