# Construit src/droit.json à partir de la base LEGI officielle (DILA, licence ouverte).
# Usage : python extraire_droit.py DOSSIER
#   DOSSIER contient legi.tar.gz (Freemium_legi_global_*.tar.gz) et deltas/ (LEGI_*.tar.gz),
#   téléchargés depuis https://echanges.dila.gouv.fr/OPENDATA/LEGI/
# Seules les versions d'articles en vigueur à la date du jour sont gardées.
import datetime, html, json, pathlib, re, sys, tarfile
import xml.etree.ElementTree as ET

BASE = pathlib.Path(sys.argv[1])
SORTIE = pathlib.Path(__file__).resolve().parent.parent / "src" / "droit.json"
JOUR = datetime.date.today().isoformat()

# préfixe -> (nom court, motif cherché dans le titre du texte)
TEXTES = {
    "L65": ("Loi du 10 juillet 1965", r"^Loi n° ?65-557 du 10 juillet 1965"),
    "D67": ("Décret du 17 mars 1967", r"^Décret n° ?67-223 du 17 mars 1967"),
    "D05": ("Décret comptable du 14 mars 2005", r"^Décret n° ?2005-240 du 14 mars 2005"),
    "A05": ("Arrêté comptable du 14 mars 2005", r"^Arrêté du 14 mars 2005 relatif aux comptes du syndicat"),
    "D19": ("Décret du 23 mai 2019 (pièces dématérialisées)", r"^Décret n° ?2019-502 du 23 mai 2019"),
    "D20": ("Décret du 21 février 2020 (état daté)", r"^Décret n° ?2020-153 du 21 février 2020"),
    "D15": ("Décret du 26 mars 2015 (contrat de syndic)", r"^Décret n° ?2015-342 du 26 mars 2015"),
}
CCH = re.compile(r"^(L711-[1-7]|L731-[1-5]|L126-31|R711-\d+|R731-\d+)$")
CCH_ID = "LEGITEXT000006074096"


def texte_de(noeud):
    if noeud is None:
        return ""
    brut = ET.tostring(noeud, encoding="unicode")
    brut = re.sub(r"<(td|th)\b[^>]*>", " | ", brut)
    brut = re.sub(r"<br\s*/?>|</p>|</tr>|</div>|</li>|</h\d>", "\n", brut)
    brut = html.unescape(re.sub(r"<[^>]+>", "", brut)).replace("\xa0", " ")
    lignes = [re.sub(r"[ \t]+", " ", l).strip(" |") if l.strip(" |") else "" for l in brut.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lignes)).strip()


articles, supprimes = {}, set()


def lire_article(contenu):
    r = ET.fromstring(contenu)
    ctx = r.find(".//CONTEXTE/TEXTE")
    if ctx is None:
        return
    titres = [t.text or "" for t in ctx.findall("TITRE_TXT")]
    num = (r.findtext(".//META_ARTICLE/NUM") or "").strip()
    pre = None
    if ctx.get("cid") == CCH_ID:
        if CCH.match(num):
            pre = "CCH"
    else:
        for p, (_, motif) in TEXTES.items():
            if any(re.search(motif, t.strip(), re.I) for t in titres):
                pre = p
    if not pre:
        return
    ident = r.findtext(".//META_COMMUN/ID")
    articles[ident] = {
        "pre": pre, "num": num, "id": ident,
        "etat": r.findtext(".//META_ARTICLE/ETAT") or "",
        "debut": r.findtext(".//META_ARTICLE/DATE_DEBUT") or "",
        "fin": r.findtext(".//META_ARTICLE/DATE_FIN") or "",
        "section": " > ".join(re.sub(r"\s+", " ", t.text or "").strip() for t in ctx.findall(".//TM/TITRE_TM")),
        "texte": texte_de(r.find(".//BLOC_TEXTUEL/CONTENU")),
    }


TITRE = re.compile("|".join([
    "65-557", "67-223", "2005-240", "comptes du syndicat des copropri", "2019-502", "2020-153", "2015-342", CCH_ID,
]).encode("utf8"))


def lire_archive(chemin):
    with tarfile.open(chemin, "r|gz") as tar:
        for m in tar:
            if "/article/" in m.name and m.name.endswith(".xml"):
                contenu = tar.extractfile(m).read()
                if TITRE.search(contenu):
                    lire_article(contenu)
            elif "liste_suppression" in m.name:
                supprimes.update(re.findall(rb"LEGIARTI\d+", tar.extractfile(m).read()))


lire_archive(BASE / "legi.tar.gz")
for d in sorted((BASE / "deltas").glob("*.tar.gz")):
    lire_archive(d)

sortie = []
for a in articles.values():
    if a["id"].encode() in supprimes or not a["texte"]:
        continue
    if not (a["debut"] <= JOUR < a["fin"]) or a["etat"].startswith(("ABROGE", "ANNULE", "PERIME", "TRANSFERE")) and a["fin"] <= JOUR:
        continue
    a = dict(a)
    a.pop("fin"), a.pop("etat")
    sortie.append(a)
sortie.sort(key=lambda a: (a["pre"], [int(x) if x.isdigit() else 0 for x in re.split(r"\D+", a["num"])], a["num"]))
SORTIE.write_text(json.dumps({"date": JOUR, "textes": {p: n for p, (n, _) in TEXTES.items()} | {"CCH": "Code de la construction et de l'habitation"}, "articles": sortie}, ensure_ascii=False, indent=0), encoding="utf8")
for p in [*TEXTES, "CCH"]:
    print(p, [a["num"] for a in sortie if a["pre"] == p])
