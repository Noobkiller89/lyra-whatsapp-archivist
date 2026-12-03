# -*- coding: utf-8 -*-
"""Bitácora de Lyra: lee lo NUEVO del archivo (sin IA) para que Lyra lo contextualice y deje notas en NOTAS\\.
  bitacora.py nuevos [--sin-marcar]   imprime los mensajes desde el último corte (por chat) y avanza el corte
  bitacora.py vigia                   bucle local sin IA: imprime UNA línea cuando hay mensajes nuevos listos para anotar
                                      (>=10 pendientes, o 4 min sin mensajes nuevos desde el último); pensado para Monitor
  bitacora.py estado                  cuántos mensajes pendientes hay por chat
  bitacora.py archivar <id> <PROY>    copia el medio/texto de un mensaje a PROYECTOS\\<PROY>\\archivos
El corte se guarda en NOTAS\\_cursor.json. Los chats que empiezan con "_" (pruebas) se ignoran.
"""
import os, sys, json, time, glob

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import lyra  # noqa: E402

NOTAS = os.path.join(AQUI, "NOTAS")
CURSOR = os.path.join(NOTAS, "_cursor.json")
UMBRAL = 10
QUIETO_S = 240
SONDEO_S = 30


def cargar_cursor():
    try:
        return json.load(open(CURSOR, encoding="utf-8"))
    except Exception:
        return {}


def guardar_cursor(c):
    os.makedirs(NOTAS, exist_ok=True)
    tmp = CURSOR + ".tmp"
    json.dump(c, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    os.replace(tmp, CURSOR)


def pendientes(cursor):
    """{carpeta: [mensajes con ts > corte]} (audios/docs ya fusionados con su transcripción/texto)."""
    out = {}
    for d in sorted(glob.glob(os.path.join(lyra.ARCH, "*"))):
        car = os.path.basename(d)
        if car.startswith("_") or not os.path.isdir(d):
            continue
        corte = cursor.get(car, 0)
        recs = []
        for a in sorted(glob.glob(os.path.join(d, "????-??-??.jsonl"))):
            if os.path.basename(a)[:10] < time.strftime("%Y-%m-%d", time.localtime(max(corte - 86400, 0))):
                continue
            recs += lyra.leer_jsonl(a)
        nuevos = [m for m in lyra.fusionar(recs) if m.get("ts", 0) > corte]
        for m in nuevos:  # texto de los documentos: para etiquetar por proyecto y hallar fechas dentro de ellos
            ta = (m.get("_doc") or {}).get("texto_archivo")
            if ta:
                try:
                    m["_doctxt"] = open(os.path.join(d, ta), encoding="utf-8", errors="ignore").read(3000)
                except Exception:
                    pass
        if nuevos:
            out[car] = nuevos
    return out


def etiquetas(m):
    """proyectos sugeridos por palabras clave (proyectos.json); Lyra confirma al anotar."""
    try:
        kw = json.load(open(os.path.join(AQUI, "proyectos.json"), encoding="utf-8"))
    except Exception:
        return []
    txt = " ".join(str(x) for x in (m.get("texto"), m.get("_transcripcion"), m.get("nombre"), m.get("_doctxt"),
                                    (m.get("cita") or {}).get("texto")) if x)
    n = lyra.norm(txt)
    return [p for p, palabras in kw.items() if any(lyra.norm(w) in n for w in palabras)]


_MESES = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7, "agosto": 8,
          "septiembre": 9, "setiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12}
_DIAS = {"lunes": 0, "martes": 1, "miercoles": 2, "jueves": 3, "viernes": 4, "sabado": 5, "domingo": 6}
_DIAS_TXT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]


def fechas(m):
    """fechas y horas mencionadas, resueltas a fecha absoluta según el día del mensaje (Lyra confirma al anotar)."""
    import re
    import datetime
    txt = " ".join(str(x) for x in (m.get("texto"), m.get("_transcripcion"), m.get("_doctxt")) if x)
    if not txt:
        return []
    n = lyra.norm(txt)
    try:
        base = datetime.date.fromisoformat(m.get("fecha"))
    except Exception:
        return []
    f, h = [], []

    def add(d):
        s = f"{d.isoformat()} {_DIAS_TXT[d.weekday()]}"
        if s not in f:
            f.append(s)

    for dd, mm, aa in re.findall(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b", n):
        dd, mm = int(dd), int(mm)
        if 1 <= dd <= 31 and 1 <= mm <= 12:
            y = int(aa) + (2000 if aa and len(aa) == 2 else 0) if aa else base.year
            try:
                add(datetime.date(y, mm, dd))
            except ValueError:
                pass
    for dd, mes in re.findall(r"\b(\d{1,2}) de (" + "|".join(_MESES) + r")\b", n):
        try:
            add(datetime.date(base.year, _MESES[mes], int(dd)))
        except ValueError:
            pass
    if re.search(r"\bpasado manana\b", n):
        add(base + datetime.timedelta(days=2))
    elif re.search(r"\bmanana\b", n) and not re.search(r"\bde la manana\b", n):
        add(base + datetime.timedelta(days=1))
    if re.search(r"\bhoy\b", n):
        add(base)
    for d in re.findall(r"\b(" + "|".join(_DIAS) + r")\b", n):
        delta = (_DIAS[d] - base.weekday()) % 7 or 7
        add(base + datetime.timedelta(days=delta))
    for hh, mi in re.findall(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", n):
        h.append(f"{int(hh):02d}:{mi}")
    for hh, suf in re.findall(r"\ba las (\d{1,2})(?: ?(am|pm|h|de la manana|de la tarde|de la noche))?\b", n):
        h.append(f"a las {hh}{(' ' + suf) if suf else ' (¿am/pm?)'}")
    if not f and not h:
        return []
    return ["fecha: " + ", ".join(f) if f else "", "hora: " + ", ".join(dict.fromkeys(h)) if h else ""]


def titulo(car):
    for c in lyra.chats_map().values():
        if c["carpeta"] == car:
            return c["titulo"]
    return car


def cmd_nuevos(args):
    cur = cargar_cursor()
    pend = pendientes(cur)
    if not pend:
        print("Sin mensajes nuevos desde el último corte.")
        return
    for car, msgs in pend.items():
        print(f"== {titulo(car)} ({len(msgs)} msg) [{car}]")
        dia = None
        for m in msgs:
            if m.get("fecha") != dia:
                dia = m.get("fecha")
                print(f"-- {dia}")
            et = etiquetas(m)
            fh = [x for x in fechas(m) if x]
            print(lyra.linea(m, ancho=900, rutas=True) + (f"  [{', '.join(et)}]" if et else "")
                  + (f"  <{'; '.join(fh)}>" if fh else ""))
        cur[car] = max(m.get("ts", 0) for m in msgs)
    if "--sin-marcar" not in args:
        guardar_cursor(cur)


def cmd_estado(_):
    pend = pendientes(cargar_cursor())
    if not pend:
        print("Bitácora al día.")
    for car, msgs in pend.items():
        print(f"{titulo(car)}: {len(msgs)} pendientes (último {msgs[-1].get('fecha')} {msgs[-1].get('hora', '')[:5]})")


def cmd_archivar(args):
    """archivar <id_mensaje> <PROYECTO>: copia el medio (y su texto/transcripción) a PROYECTOS\\<PROYECTO>\\archivos."""
    import shutil
    if len(args) < 2:
        print("uso: bitacora.py archivar <id_mensaje> <PROYECTO>")
        return
    mid, proy = args[0], args[1]
    destino = os.path.join(AQUI, "PROYECTOS", proy, "archivos")
    if not os.path.isdir(os.path.join(AQUI, "PROYECTOS", proy)):
        print(f"No existe el proyecto {proy} en PROYECTOS\\")
        return
    for d in glob.glob(os.path.join(lyra.ARCH, "*")):
        if not os.path.isdir(d):
            continue
        recs = []
        for a in sorted(glob.glob(os.path.join(d, "????-??-??.jsonl"))):
            recs += lyra.leer_jsonl(a)
        for m in lyra.fusionar(recs):
            if m.get("id") != mid:
                continue
            os.makedirs(destino, exist_ok=True)
            med = m.get("media") or ""
            if med and not os.path.isabs(med):
                med = os.path.join(d, med)
            copiados = []
            if med and os.path.exists(med):
                for src in (med, med + ".txt"):
                    if os.path.exists(src):
                        shutil.copy2(src, destino)
                        copiados.append(os.path.basename(src))
            if m.get("_transcripcion"):
                nombre = f"{m.get('fecha')}_{m.get('hora', '')[:5].replace(':', '')}_{m.get('autor', 'x')}_audio.txt".replace(" ", "_")
                open(os.path.join(destino, nombre), "w", encoding="utf-8").write(m["_transcripcion"])
                copiados.append(nombre)
            if not copiados:
                nombre = f"{m.get('fecha')}_{m.get('hora', '')[:5].replace(':', '')}_{m.get('autor', 'x')}_mensaje.txt".replace(" ", "_")
                open(os.path.join(destino, nombre), "w", encoding="utf-8").write(m.get("texto", ""))
                copiados.append(nombre)
            print(f"Archivado en PROYECTOS\\{proy}\\archivos: {', '.join(copiados)}")
            return
    print("No encontré ese id de mensaje.")


def cmd_vigia(_):
    avisado = {}  # carpeta -> ts del último mensaje ya avisado
    while True:
        try:
            pend = pendientes(cargar_cursor())
            total, ultimo, listos = 0, 0, []
            for car, msgs in pend.items():
                u = max(m.get("ts", 0) for m in msgs)
                if avisado.get(car) == u:
                    continue
                total += len(msgs)
                ultimo = max(ultimo, u)
                listos.append((car, len(msgs), u))
            if total and (total >= UMBRAL or time.time() - ultimo >= QUIETO_S):
                det = ", ".join(f"{titulo(c)}: {n}" for c, n, _ in listos)
                print(f"[BITACORA] {total} mensajes nuevos listos para anotar ({det}) -> bitacora.py nuevos", flush=True)
                for c, _n, u in listos:
                    avisado[c] = u
        except Exception as e:
            print(f"[BITACORA] error en la vigía: {e}", flush=True)
        time.sleep(SONDEO_S)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "estado"
    {"nuevos": cmd_nuevos, "estado": cmd_estado, "vigia": cmd_vigia, "archivar": cmd_archivar}.get(cmd, cmd_estado)(sys.argv[2:])
