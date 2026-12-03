# -*- coding: utf-8 -*-
"""python -I extraer.py <archivo> [salida.txt]
Extrae el texto de PDF, Word (docx), Excel (xlsx/xlsm/xls), PowerPoint (pptx), csv, txt, md, json, html.
Escribe el texto en salida.txt (si se da) y SIEMPRE imprime una línea JSON: {"chars","paginas","nota"} (o el texto si no hay salida).
Sin IA: solo lectura de formatos. PDFs escaneados no tienen texto: usar `lyra.py paginas` y mirar las imágenes."""
import os, sys, json, zipfile, csv, re
import xml.etree.ElementTree as ET

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

MAX_CHARS = 400_000
MAX_FILAS = 3000


def pdf(p):
    import fitz
    d = fitz.open(p)
    out = []
    for i, pg in enumerate(d, 1):
        t = pg.get_text().strip()
        if t:
            out.append(f"--- pág {i} ---\n{t}")
    nota = "" if out else "PDF sin texto (escaneado): usar lyra.py paginas para ver las imágenes"
    return "\n".join(out), d.page_count, nota


def docx(p):
    import docx as D
    d = D.Document(p)
    out = [x.text for x in d.paragraphs if x.text.strip()]
    for ti, t in enumerate(d.tables, 1):
        out.append(f"--- tabla {ti} ---")
        for r in t.rows:
            out.append(" | ".join(c.text.strip().replace("\n", " ") for c in r.cells))
    return "\n".join(out), None, ""


def xlsx(p):
    import openpyxl
    wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
    out = []
    for ws in wb.worksheets:
        out.append(f"--- hoja: {ws.title} ---")
        n = 0
        for row in ws.iter_rows(values_only=True):
            vals = ["" if v is None else str(v) for v in row]
            if any(v.strip() for v in vals):
                out.append("\t".join(vals).rstrip())
                n += 1
                if n >= MAX_FILAS:
                    out.append(f"... (hoja recortada a {MAX_FILAS} filas)")
                    break
    return "\n".join(out), len(wb.worksheets), ""


def xls(p):
    import xlrd
    wb = xlrd.open_workbook(p)
    out = []
    for ws in wb.sheets():
        out.append(f"--- hoja: {ws.name} ---")
        for r in range(min(ws.nrows, MAX_FILAS)):
            vals = [str(c.value) for c in ws.row(r)]
            if any(v.strip() for v in vals):
                out.append("\t".join(vals).rstrip())
    return "\n".join(out), wb.nsheets, ""


def pptx(p):
    ns = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    out = []
    with zipfile.ZipFile(p) as z:
        slides = sorted((n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)),
                        key=lambda n: int(re.findall(r"\d+", n)[0]))
        for i, n in enumerate(slides, 1):
            raiz = ET.fromstring(z.read(n))
            t = " ".join(x.text for x in raiz.iter(ns + "t") if x.text)
            if t.strip():
                out.append(f"--- diapositiva {i} ---\n{t}")
    return "\n".join(out), len(slides), ""


def texto_plano(p):
    b = open(p, "rb").read(MAX_CHARS * 4)
    for enc in ("utf-8-sig", "utf-16", "cp1252", "latin-1"):
        try:
            s = b.decode(enc)
            break
        except Exception:
            continue
    ext = os.path.splitext(p)[1].lower()
    if ext in (".html", ".htm"):
        s = re.sub(r"<(script|style).*?</\1>", " ", s, flags=re.S | re.I)
        s = re.sub(r"<[^>]+>", " ", s)
        s = re.sub(r"[ \t]+", " ", s)
    return s, None, ""


def extraer(p):
    ext = os.path.splitext(p)[1].lower()
    if ext == ".pdf":
        return pdf(p)
    if ext in (".docx", ".dotx", ".docm"):
        return docx(p)
    if ext in (".xlsx", ".xlsm"):
        return xlsx(p)
    if ext == ".xls":
        return xls(p)
    if ext == ".pptx":
        return pptx(p)
    if ext in (".csv", ".tsv", ".txt", ".md", ".json", ".xml", ".html", ".htm", ".log", ".rtf"):
        return texto_plano(p)
    return "", None, f"formato {ext or '?'} sin extractor (doc/ppt antiguos: pedir que lo reenvíen como docx/pptx/pdf)"


if __name__ == "__main__":
    ruta = sys.argv[1]
    salida = sys.argv[2] if len(sys.argv) > 2 else None
    try:
        texto, pag, nota = extraer(ruta)
    except Exception as e:
        texto, pag, nota = "", None, f"error: {type(e).__name__}: {e}"[:300]
    if len(texto) > MAX_CHARS:
        texto = texto[:MAX_CHARS] + "\n... (recortado)"
        nota = (nota + " texto recortado").strip()
    if salida:
        if texto:
            with open(salida, "w", encoding="utf-8") as f:
                f.write(texto)
        print(json.dumps({"chars": len(texto), "paginas": pag, "nota": nota}, ensure_ascii=False))
    else:
        print(texto)
        if nota:
            print(f"[{nota}]", file=sys.stderr)
