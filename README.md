# Lyra — WhatsApp Archivist & Event-Driven Assistant

**An AI-assistant backbone for a WhatsApp account you operate: it archives every message (text, voice notes, documents) into a searchable local index, transcribes audio, extracts text from PDF/Word/Excel/PowerPoint, and wakes an LLM *only* when something actually needs an answer — by event, with no polling and no timers.**

Used day-to-day to run a community group's memory: nothing said in the group is lost, every audio becomes text, every document becomes searchable, and the assistant answers questions about the archive on demand. This repository holds the **sanitized code only** — no messages, contacts, media, indexes or credentials.

## What it does

| Piece | Role |
|---|---|
| `vigilante.js` + `pagina.js` | **Watcher.** Drives an already-logged-in WhatsApp Web tab through the Chrome DevTools Protocol (no UI clicks), archives each message to `ARCHIVO/<chat>/<date>.jsonl`, queues voice notes and documents for processing, and decides whether the assistant must wake up (mention, reply to the assistant, DM from a registered member). |
| `transcribir.py` | Local speech-to-text for voice notes (faster-whisper) — private, free, offline. |
| `extraer.py` | Text extraction from PDF, DOCX, XLSX, PPTX and CSV so attachments are searchable. |
| `lyra.py` | **Query CLI** over the archive: `estado`, `chats`, `ultimos`, `buscar "words"`, `msg`, `leer`, `paginas`. Short output by design (token-cheap for LLMs). |
| `bitacora.py` | Digest of everything new since the last cut, per chat (transcribed audio and document paths included) — the basis for daily notes. |
| `lanzador_eventos.js` | **Event launcher.** Sleeps without any timer on a filesystem watcher over the message log and prints new lines when the watcher writes them, so an LLM session can block on it. |
| `responder.js`, `enviar_dm.js`, `marcar_leido.js` | Reply (quoted) inside the chat, open a DM, mark read/listened — all in-page, rate-aware. |

## Design principles

- **Event-driven, zero polling:** wake-ups come from `fs.watch` on an alert log; the LLM is idle (and free) until a human needs something.
- **Cheap by construction:** archiving, transcription and extraction involve no LLM tokens; the model only sees short queries.
- **Local-first privacy:** everything is stored on disk; speech-to-text runs locally.
- **Graceful processing queue:** one heavy item at a time (transcription/extraction), videos archived but not processed.
- **Operator safety:** reply/DM tools are separate commands that a human (or a supervised agent) must invoke; strangers' DMs are archived but never wake the assistant.

## Run (outline)

```bash
pip install faster-whisper pymupdf python-docx openpyxl python-pptx
# open WhatsApp Web in a Chrome profile started with --remote-debugging-port=9222, linked to your account
node vigilante.js              # archive + wake-up events
python lyra.py buscar "invoice" --chat team
```

## Notes & responsible use

- Use only on accounts and groups where members know the archive/assistant exists. Respect WhatsApp's terms and local privacy law.
- Placeholders such as `YOUR_CHAT_ID@g.us` and `5939XXXXXXXX` must be replaced with your own values. Comments and some strings are in Spanish.

## License

MIT — see [LICENSE](LICENSE).
