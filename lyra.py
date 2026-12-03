# -*- coding: utf-8 -*-
"""Consulta del archivo de Lyra (salida corta, pensada para gastar pocos tokens). Solo librería estándar (+ fitz para `paginas`).
  lyra.py estado                              vigilante vivo, mensajes archivados, última alerta
  lyra.py chats                               chats archivados (carpeta, id, nº de días)
  lyra.py ultimos <chat|chat_id> [N=10] [--dia AAAA-MM-DD]   últimos N mensajes (audios ya transcritos, docs con ruta del texto)
  lyra.py buscar "palabras" [--chat X] [--n 8] [--desde AAAA-MM-DD]   búsqueda en TODO el archivo (mensajes, audios, documentos)
  lyra.py msg <id_mensaje>                    un mensaje completo con cita, transcripción y rutas
  lyra.py leer <id_mensaje|ruta> [--desde 0] [--max 6000]   texto extraído de un documento archivado
  lyra.py fotogramas <video> [n=4]            extrae n fotogramas (ffmpeg) para describir un video SOLO si lo piden
  lyra.py paginas <pdf> [n=3] [--desde 1]     renderiza páginas de un PDF a PNG (PDF escaneado / ver gráficos)
  lyra.py indexar                             (se hace solo al buscar) indexa lo nuevo
"""
import os, sys, re, json, sqlite3, unicodedata, subprocess, glob

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

AQUI = os.path.dirname(os.path.abspath(__file__))
ARCH = os.path.join(AQUI, "ARCHIVO")
DB = os.path.join(AQUI, "indice.db")


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def clip(s, n):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def chats_map():
    try:
        return json.load(open(os.path.join(ARCH, "_chats.json"), encoding="utf-8"))
    except Exception:
        return {}


def carpeta_de(q):
    """chat por id, por nombre de carpeta o por parte del título."""
    m = chats_map()
    if q in m:
        return m[q]["carpeta"]
    nq = norm(q)
    for cid, c in m.items():
        if norm(c["carpeta"]) == nq.replace(" ", "_") or nq == norm(c["titulo"]):
            return c["carpeta"]
    for cid, c in m.items():
        if nq in norm(c["titulo"]) or nq.replace(" ", "_") in norm(c["carpeta"]):
            return c["carpeta"]
    return None


def excluidos():
    """ventanas de PRUEBAS (ARCHIVO\\_excluir.json: carpeta, fecha, desde/hasta HH:MM:SS, motivo) que Lyra ignora al buscar/leer; los datos siguen en disco."""
    try:
        return json.load(open(os.path.join(ARCH, "_excluir.json"), encoding="utf-8"))
    except Exception:
        return []


def es_prueba(carpeta, fecha, hora):
    h = (hora or "")[:8]
    return any(e.get("carpeta") == carpeta and e.get("fecha") == fecha and e["desde"] <= h <= e["hasta"] for e in excluidos())


def leer_jsonl(ruta):
    out = []
    with open(ruta, encoding="utf-8") as f:
        for l in f:
            l = l.strip()
            if l:
                try:
                    out.append(json.loads(l))
                except Exception:
                    pass
    if excluidos():
        car, fecha = os.path.basename(os.path.dirname(ruta)), os.path.basename(ruta)[:10]
        out = [r for r in out if not es_prueba(car, fecha, r.get("hora"))]
    return out


def registros_chat(carpeta, dias=None):
    archivos = sorted(glob.glob(os.path.join(ARCH, carpeta, "????-??-??.jsonl")))
    if dias:
        archivos = [a for a in archivos if os.path.basename(a)[:10] in dias]
    recs = []
    for a in archivos:
        recs += leer_jsonl(a)
    return recs


def fusionar(recs):
    """une transcripciones / texto de documentos / errores al mensaje al que se refieren; devuelve mensajes en orden."""
    extra = {}
    msgs = []
    for r in recs:
        if r.get("ref"):
            extra.setdefault(r["ref"], []).append(r)
        elif r.get("id"):
            msgs.append(r)
    for m in msgs:
        for e in extra.get(m["id"], []):
            if e["tipo"] == "transcripcion":
                m["_transcripcion"] = e.get("texto", "")
            elif e["tipo"] == "doc_texto":
                m["_doc"] = e
            elif e["tipo"].startswith("_"):
                m["_aviso"] = e["tipo"] + (": " + e.get("error", "") if e.get("error") else "")
    msgs.sort(key=lambda m: m.get("ts", 0))
    return msgs


def linea(m, ancho=400, rutas=False):
    t = m.get("tipo", "")
    partes = [m.get("hora", "")[:5], m.get("autor", "?")]
    cuerpo = clip(m.get("texto", ""), ancho)
    if t in ("ptt", "audio"):
        tr = m.get("_transcripcion")
        cuerpo = f"[audio {int(m.get('dur', 0))}s] «{clip(tr, ancho)}»" if tr else f"[audio {int(m.get('dur', 0))}s, sin transcribir aún]"
    elif t == "image":
        cuerpo = f"[imagen {m.get('media', '')}] {cuerpo}".strip()
    elif t == "video":
        cuerpo = f"[video {int(m.get('dur', 0))}s {m.get('media', '')}] {cuerpo}".strip()
    elif t == "document":
        d = m.get("_doc") or {}
        info = f"{d.get('paginas')} pág, " if d.get("paginas") else ""
        info += f"{d.get('chars')} car" if d.get("chars") else (d.get("nota") or "sin texto extraído")
        cuerpo = f"[documento {m.get('nombre', '')} ({info}) {m.get('media', '')}] {cuerpo}".strip()
    elif t == "sticker":
        cuerpo = "[sticker]"
    elif t == "gp2":
        a = m.get("aviso") or {}
        cuerpo = f"[aviso grupo: {a.get('subtipo')} {', '.join(a.get('a') or [])}]"
    elif t == "location":
        cuerpo = f"[ubicación {m.get('loc')}] {cuerpo}"
    elif t == "poll_creation":
        e = m.get("encuesta") or {}
        cuerpo = f"[encuesta] {e.get('pregunta')} {e.get('opciones')}"
    elif t not in ("chat",):
        cuerpo = f"[{t}] {cuerpo}"
    s = f"{' '.join(partes)}: {cuerpo}"
    c = m.get("cita")
    if c:
        s += f"\n    ↳ responde a {c.get('autor') or '?'}: \"{clip(c.get('texto', ''), 120)}\""
    if m.get("_aviso"):
        s += f"  ({m['_aviso']})"
    return s


def cmd_ultimos(args):
    n = 10
    dia = None
    chat = None
    i = 0
    while i < len(args):
        if args[i] == "--dia":
            dia = args[i + 1]
            i += 2
        elif re.fullmatch(r"\d+", args[i]) and chat:
            n = int(args[i])
            i += 1
        else:
            chat = args[i]
            i += 1
    car = carpeta_de(chat or "")
    if not car:
        print("chat no encontrado. Chats:", ", ".join(c["carpeta"] for c in chats_map().values()))
        return
    archivos = sorted(glob.glob(os.path.join(ARCH, car, "????-??-??.jsonl")))
    if dia:
        archivos = [a for a in archivos if os.path.basename(a).startswith(dia)]
    recs = []
    for a in reversed(archivos):
        recs = leer_jsonl(a) + recs
        if len(fusionar(recs)) >= n:
            break
    msgs = fusionar(recs)[-n:]
    ult = None
    for m in msgs:
        if m.get("fecha") != ult:
            ult = m.get("fecha")
            print(f"== {ult}")
        print(linea(m))


# ---------------- índice ----------------
def abrir_db():
    db = sqlite3.connect(DB)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS fuentes(ruta TEXT PRIMARY KEY, offset INTEGER);
        CREATE TABLE IF NOT EXISTS msgs(id TEXT PRIMARY KEY, chat TEXT, carpeta TEXT, autor TEXT, fecha TEXT, hora TEXT, tipo TEXT);
        CREATE VIRTUAL TABLE IF NOT EXISTS f USING fts5(n, orig UNINDEXED, id UNINDEXED, tipo UNINDEXED, chat UNINDEXED, autor UNINDEXED, fecha UNINDEXED, hora UNINDEXED, tokenize='unicode61 remove_diacritics 2');
    """)
    return db


def trozos(texto, tam=700):
    texto = re.sub(r"[ \t]+", " ", texto)
    pos = 0
    while pos < len(texto):
        fin = min(len(texto), pos + tam)
        if fin < len(texto):
            s = texto.rfind("\n", pos, fin)
            if s > pos + tam // 2:
                fin = s
        yield texto[pos:fin].strip()
        pos = fin


def indexar(verbose=False):
    db = abrir_db()
    nuevos = 0
    for carpeta in sorted(os.listdir(ARCH)):
        base = os.path.join(ARCH, carpeta)
        if not os.path.isdir(base) or carpeta.startswith("_"):
            continue
        for a in sorted(glob.glob(os.path.join(base, "????-??-??.jsonl"))):
            row = db.execute("SELECT offset FROM fuentes WHERE ruta=?", (a,)).fetchone()
            off = row[0] if row else 0
            if os.path.getsize(a) <= off:
                continue
            with open(a, "rb") as f:
                f.seek(off)
                datos = f.read()
            fin = datos.rfind(b"\n") + 1
            for l in datos[:fin].decode("utf-8", "replace").split("\n"):
                if not l.strip():
                    continue
                try:
                    r = json.loads(l)
                except Exception:
                    continue
                if r.get("id") and not r.get("ref"):
                    db.execute("INSERT OR REPLACE INTO msgs VALUES(?,?,?,?,?,?,?)", (r["id"], r.get("chat", ""), carpeta, r.get("autor", ""), r.get("fecha", ""), r.get("hora", ""), r.get("tipo", "")))
                    txt = " ".join(x for x in [r.get("texto", ""), r.get("nombre", ""), (r.get("encuesta") or {}).get("pregunta", "") if r.get("encuesta") else "", (r.get("loc") or {}).get("lugar", "") if r.get("loc") else ""] if x)
                    if txt.strip():
                        db.execute("INSERT INTO f VALUES(?,?,?,?,?,?,?,?)", (norm(txt), txt, r["id"], r.get("tipo", ""), r.get("chat", ""), r.get("autor", ""), r.get("fecha", ""), r.get("hora", "")))
                        nuevos += 1
                elif r.get("tipo") in ("transcripcion", "doc_texto") and r.get("ref"):
                    m = db.execute("SELECT chat, autor, fecha, hora FROM msgs WHERE id=?", (r["ref"],)).fetchone() or (r.get("chat", ""), "", "", "")
                    if r["tipo"] == "transcripcion":
                        pedazos, tipo = ([r.get("texto", "")] if r.get("texto") else []), "audio"
                    else:
                        pedazos, tipo = [], "documento"
                        side = os.path.join(base, (r.get("texto_archivo") or "").replace("/", os.sep))
                        if r.get("texto_archivo") and os.path.isfile(side):
                            pedazos = list(trozos(open(side, encoding="utf-8", errors="replace").read()))
                    for p in pedazos:
                        if p.strip():
                            db.execute("INSERT INTO f VALUES(?,?,?,?,?,?,?,?)", (norm(p), p, r["ref"], tipo, m[0], m[1], m[2], m[3]))
                            nuevos += 1
            db.execute("INSERT OR REPLACE INTO fuentes VALUES(?,?)", (a, off + fin))
    db.commit()
    if verbose:
        print(f"indexado: {nuevos} fragmentos nuevos")
    return db


def cmd_buscar(args):
    chat = desde = None
    n = 8
    palabras = []
    i = 0
    while i < len(args):
        if args[i] == "--chat":
            chat = args[i + 1]
            i += 2
        elif args[i] == "--n":
            n = int(args[i + 1])
            i += 2
        elif args[i] == "--desde":
            desde = args[i + 1]
            i += 2
        else:
            palabras.append(args[i])
            i += 1
    toks = [t for t in re.findall(r"[a-z0-9ñ]+", norm(" ".join(palabras))) if len(t) > 1]
    if not toks:
        print("uso: lyra.py buscar \"palabras\" [--chat X] [--n 8] [--desde AAAA-MM-DD]")
        return
    db = indexar()
    car = carpeta_de(chat) if chat else None
    filas = []
    for modo in (" AND ", " OR "):
        q = modo.join(f'"{t}"*' for t in toks)
        filas = db.execute("SELECT f.orig, f.id, f.tipo, f.chat, f.autor, f.fecha, f.hora, f.n FROM f WHERE f MATCH ? ORDER BY bm25(f) LIMIT 200", (q,)).fetchall()
        if car:
            ids = {r[0] for r in db.execute("SELECT id FROM msgs WHERE carpeta=?", (car,))}
            filas = [x for x in filas if x[1] in ids]
        if desde:
            filas = [x for x in filas if x[5] >= desde]
        if excluidos():
            cmap = dict(db.execute("SELECT id, carpeta FROM msgs").fetchall())
            filas = [x for x in filas if not es_prueba(cmap.get(x[1], ""), x[5], x[6])]
        if filas or len(toks) == 1:
            break
    if not filas:
        print("sin resultados")
        return
    vistos = set()
    k = 0
    for orig, mid, tipo, ch, autor, fecha, hora, nn in filas:
        if (mid, tipo) in vistos:
            continue
        vistos.add((mid, tipo))
        pos = max((nn.find(t) for t in toks if nn.find(t) >= 0), default=0)
        ini = max(0, pos - 90)
        frag = clip(orig[ini: ini + 260], 260)
        print(f"[{fecha} {hora[:5]}] {ch} | {autor} | {tipo}: {frag}\n    id={mid}")
        k += 1
        if k >= n:
            break


def buscar_msg(mid):
    db = indexar()
    r = db.execute("SELECT carpeta, fecha FROM msgs WHERE id=?", (mid,)).fetchone()
    if not r:
        return None, None
    recs = leer_jsonl(os.path.join(ARCH, r[0], r[1] + ".jsonl"))
    for m in fusionar(recs):
        if m["id"] == mid:
            return r[0], m
    return r[0], None


def cmd_msg(args):
    car, m = buscar_msg(args[0])
    if not m:
        print("mensaje no encontrado")
        return
    print(linea(m, 4000))
    if m.get("media"):
        print("  archivo:", os.path.join(ARCH, car, m["media"].replace("/", os.sep)))
    if m.get("_doc") and m["_doc"].get("texto_archivo"):
        print("  texto extraído:", os.path.join(ARCH, car, m["_doc"]["texto_archivo"].replace("/", os.sep)))


def cmd_leer(args):
    desde, mx = 0, 6000
    pos = []
    i = 0
    while i < len(args):
        if args[i] == "--desde":
            desde = int(args[i + 1])
            i += 2
        elif args[i] == "--max":
            mx = int(args[i + 1])
            i += 2
        else:
            pos.append(args[i])
            i += 1
    if not pos:
        print("uso: lyra.py leer <id_mensaje|ruta>")
        return
    q = pos[0]
    ruta = None
    if os.path.isfile(q):
        ruta = q
    else:
        car, m = buscar_msg(q)
        if m and m.get("_doc") and m["_doc"].get("texto_archivo"):
            ruta = os.path.join(ARCH, car, m["_doc"]["texto_archivo"].replace("/", os.sep))
        elif m and m.get("media"):
            f = os.path.join(ARCH, car, m["media"].replace("/", os.sep))
            r = subprocess.run([sys.executable, "-I", os.path.join(AQUI, "extraer.py"), f], capture_output=True, text=True, encoding="utf-8")
            txt = r.stdout
            print(txt[desde: desde + mx] or "(sin texto) " + r.stderr.strip())
            return
    if not ruta:
        print("no encontré texto para eso (¿es un PDF escaneado o una imagen? usar `paginas` o mirar la imagen)")
        return
    txt = open(ruta, encoding="utf-8", errors="replace").read()
    print(txt[desde: desde + mx])
    if desde + mx < len(txt):
        print(f"\n[... faltan {len(txt) - desde - mx} caracteres: seguir con --desde {desde + mx}]")


def cmd_fotogramas(args):
    f = args[0]
    n = int(args[1]) if len(args) > 1 else 4
    if not os.path.isfile(f):
        print("no existe", f)
        return
    d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], capture_output=True, text=True).stdout.strip()
    dur = float(d) if d else 0
    out = os.path.join(ARCH, "_trabajo", "fotogramas", os.path.splitext(os.path.basename(f))[0])
    os.makedirs(out, exist_ok=True)
    for k in range(n):
        t = dur * (k + 0.5) / n
        p = os.path.join(out, f"f{k + 1}.jpg")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", f, "-frames:v", "1", "-vf", "scale=640:-2", p])
        if os.path.isfile(p):
            print(p)
    print(f"(video de {dur:.0f}s) — mirar los .jpg con Read; el audio del video no se transcribe salvo que lo pidan")


def cmd_paginas(args):
    import fitz
    f = args[0]
    pos = [a for a in args[1:] if not a.startswith("--")]
    n = int(pos[0]) if pos else 3
    desde = int(args[args.index("--desde") + 1]) if "--desde" in args else 1
    d = fitz.open(f)
    out = os.path.join(ARCH, "_trabajo", "paginas", os.path.splitext(os.path.basename(f))[0])
    os.makedirs(out, exist_ok=True)
    for i in range(desde - 1, min(d.page_count, desde - 1 + n)):
        p = os.path.join(out, f"p{i + 1}.png")
        d[i].get_pixmap(matrix=fitz.Matrix(1.5, 1.5)).save(p)
        print(p)
    print(f"(PDF de {d.page_count} páginas)")


def cmd_estado(_):
    try:
        e = json.load(open(os.path.join(AQUI, "estado.json"), encoding="utf-8"))
    except Exception:
        print("sin estado.json: el vigilante nunca arrancó")
        return
    pid = e.get("pid")
    vivo = False
    if pid:
        r = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True)
        vivo = str(pid) in r.stdout
    print(f"vigilante pid {pid}: {'VIVO' if vivo else 'CAÍDO (ver LEEME.md para reiniciar)'} · conectado a WhatsApp: {e.get('conectado')} · desde {e.get('desde')}")
    print(f"mensajes archivados en esta corrida: {e.get('mensajes')} · alertas: {e.get('alertas')} · último: {e.get('ultimo')}")


def cmd_chats(_):
    for cid, c in chats_map().items():
        dias = len(glob.glob(os.path.join(ARCH, c["carpeta"], "????-??-??.jsonl")))
        print(f"{c['carpeta']:<35} {cid:<34} {dias} día(s)  «{c['titulo']}»")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(0)
    cmd, args = sys.argv[1], sys.argv[2:]
    {"ultimos": cmd_ultimos, "buscar": cmd_buscar, "msg": cmd_msg, "leer": cmd_leer, "fotogramas": cmd_fotogramas, "paginas": cmd_paginas,
     "estado": cmd_estado, "chats": cmd_chats, "indexar": lambda a: indexar(True)}.get(cmd, lambda a: print(__doc__))(args)
