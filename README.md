# retro-chess

Online-Schach im Look eines X11-Dateimanagers von 1998. Zwei Geräte spielen
über einen Einladungslink gegeneinander, ein eingebauter Stockfish gibt auf
Wunsch Tipps auf Deutsch.

```
┌─ Repo-Root ─────────────┐        ┌─ worker/ ───────────────┐
│ index.html   das Spiel  │◄─ WS ─►│ Cloudflare Worker       │
│ vendor/      chess.js   │        │  + Durable Object       │
│ engine/      Stockfish  │        │  = eine Partie pro Raum │
└─ GitHub Pages, statisch ┘        └─ Regeln, Uhr, Verteilung ┘
```

Auf deinem Rechner läuft dauerhaft **nichts**. Die Seite liegt statisch auf
GitHub Pages, die Partie lebt für maximal 24 Stunden in einem Cloudflare
Durable Object und verschwindet danach von selbst.

---

## Was drin ist

* **Retro-Optik** – Pixelfiguren (16×16, von Hand gesetzt), Terminal-Statuszeile,
  kantige Rahmen, 8-Bit-Töne aus dem WebAudio-Oszillator. Keine Schriftart,
  kein Bild, kein CDN wird nachgeladen.
* **Drei Spielarten** – online über Link, gegen den Rechner (fünf Stufen),
  oder zu zweit am selben Gerät.
* **Tipps, an- und abschaltbar** – Bewertungsbalken, gelber Vorschlagspfeil,
  Warnung bei ungedeckten Figuren und Patzererkennung nach jedem Zug
  („Das war ein Fehler (−2,4)"). Knopf `tipps: an/aus` oder Taste `h`.
* **Schachuhr** – der Server führt sie, nicht der Browser. Wer die Verbindung
  verliert, verliert trotzdem Zeit; Reconnect stellt alles wieder her.
* **Server-Schiedsrichter** – jeder Zug wird im Worker mit chess.js geprüft.
  Ein manipulierter Client kann nicht schummeln.

Tastatur: `f` dreht das Brett, `h` fragt einen Tipp an, `Esc` schließt Dialoge.

---

## Aufbauen – drei Schritte

### 1. Den Worker zu Cloudflare schicken

Du brauchst einen kostenlosen Cloudflare-Account. Durable Objects sind seit
April 2025 im Free Plan enthalten, mit SQLite als Speicher – genau das nutzt
die `wrangler.toml`.

```bash
cd worker
npm install
npx wrangler login          # öffnet den Browser
npx wrangler deploy
```

Am Ende steht dort eine Adresse wie

```
https://retro-chess.dein-name.workers.dev
```

Die brauchst du gleich.

### 2. Die Adresse ins Spiel eintragen

In `index.html`, ziemlich weit oben im `<script type="module">`:

```js
const DEFAULT_API = 'https://retro-chess.DEIN-SUBDOMAIN.workers.dev';
```

Ersetze die Zeile durch deine echte Worker-Adresse. Das ist die einzige
Stelle, die du anfassen musst.

### 3. Auf GitHub Pages legen

Im Ordner `C:\Users\phbla\Desktop\chess` einmal:

```bash
git init -b main
git add -A
git commit -m "retro-chess: Online-Schach im Retro-Look mit Stockfish-Tipps"
git remote add origin https://github.com/Planschi-tech/chess.git
git push -u origin main
```

Dann im Repo unter **Settings → Pages** als Quelle `main` / `/ (root)`
auswählen. Das Spiel liegt im Root, der Worker daneben in `worker/` — Pages
liefert den einfach mit aus, was harmlos ist, da dort keine Geheimnisse
stehen. Nach ein, zwei Minuten läuft das Spiel unter

```
https://DEIN-NAME.github.io/retro-chess/
```

Die Engine ist 7,3 MB groß und liegt mit im Repo – das ist Absicht. Sie muss
vom selben Server kommen wie die Seite, sonst blockiert der Browser den
Web Worker. Git LFS brauchst du nicht, das Limit liegt bei 100 MB pro Datei.

---

## Spielen

`neue partie` → `online` → Bedenkzeit wählen → `los`. Es erscheint ein Link
der Form `…/retro-chess/#K7F2Q`. Den schickst du dem Gegner. Sobald er ihn
öffnet, startet die Partie; wer den Raum angelegt hat, ist der Host und
bekommt die gewählte Farbe.

Der Raumcode steht auch in der Adresszeile. Wer die Seite neu lädt oder das
Handy sperrt, kommt über denselben Link an denselben Platz zurück – der
Browser merkt sich die Spielerkennung in `localStorage`.

---

## Was das kostet

Nichts, solange du nicht in ganz andere Größenordnungen kommst. Der freie
Cloudflare-Plan deckt 100 000 Worker-Anfragen pro Tag ab; eine Schachpartie
braucht davon eine Handvoll, weil die Züge über eine offene WebSocket-Leitung
laufen. Zwischen zwei Zügen schläft das Durable Object dank
WebSocket-Hibernation und kostet keine Rechenzeit. GitHub Pages ist für
öffentliche Repos ohnehin gratis.

---

## Testen

```bash
# Backend: Narrenmatt, Uhr, Reconnect, Revanche, Raum voll
cd worker
npx wrangler dev &
node test-game.mjs

# Frontend lokal, gegen den lokalen Worker:
cd ..
python3 -m http.server 8080
# dann im Browser:
# http://127.0.0.1:8080/index.html?api=http://127.0.0.1:8787
```

Der Parameter `?api=` überschreibt die eingebaute Worker-Adresse und bleibt
im Einladungslink erhalten – so kannst du zu zweit testen, bevor irgendetwas
deployed ist.

---

## Aufbau der Dateien

```
index.html          alles: Optik, Brett, Netzwerk, Tipplogik (~1200 Zeilen)
vendor/             chess.js 1.4 – Regelwerk (BSD-2)
engine/             Stockfish 18 lite, Single-Thread-WASM (GPLv3)
worker/src/index.js Worker + Durable Object GameRoom
worker/test-game.mjs Integrationstest für das Backend
```

Warum der Single-Thread-Build: die Mehrkern-Variante braucht
`SharedArrayBuffer` und damit die Header `Cross-Origin-Opener-Policy` und
`Cross-Origin-Embedder-Policy`. GitHub Pages kann keine eigenen Header
setzen. Die Single-Thread-Version spielt trotzdem weit über Meisterstärke.

## Lizenzen

Stockfish steht unter der **GPLv3** (`engine/STOCKFISH-LICENSE-GPLv3.txt`).
Wenn du das Spiel öffentlich weitergibst, gilt das für das Gesamtwerk mit –
Quelltext offenlegen genügt, und der liegt bei GitHub Pages ohnehin offen.
chess.js steht unter BSD-2-Clause.
