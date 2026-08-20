# retro-chess

Online-Schach im Look eines X11-Dateimanagers von 1998. Zwei Geräte spielen
über einen Einladungslink gegeneinander, ein eingebauter Stockfish gibt auf
Wunsch Tipps auf Deutsch.

**Kein Server, kein Konto, nichts zu deployen.** Die Seite liegt statisch auf
GitHub Pages, die Partie lebt in den beiden Browsern.

```
┌─ Browser A (Host) ──────┐                    ┌─ Browser B (Gast) ──┐
│ Spielleitung: Regeln,   │◄── WebRTC direkt ──►│ zeigt an, schickt   │
│ Uhr, Remis, Revanche    │    (Nostr-Relays    │ Zugwünsche          │
│ index.html + chess.js   │     nur zum         │                     │
│ Stockfish für Tipps     │     Kennenlernen)   │                     │
└─────────────────────────┘                    └─────────────────────┘
             ╲                                        ╱
              ╲── Rückfall: öffentliches MQTT-Relay ──╱
                  (nur wenn WebRTC nicht durchkommt,
                   Nutzlast AES-GCM-verschlüsselt)
```

---

## Wie die Verbindung zustande kommt

1. **Direkt.** Trystero verabredet über öffentliche Nostr-Relays eine
   WebRTC-Verbindung zwischen den beiden Browsern. Danach laufen die Züge von
   Gerät zu Gerät, über niemandes Server. Die Relays sehen nur die
   Kontaktaufnahme, und auch die ist mit dem Linkgeheimnis verschlüsselt.
2. **Rückfall aufs Relay.** Kommt binnen neun Sekunden keine Direktverbindung
   zustande — symmetrisches NAT, strenge Mobilfunknetze, abgeschaltetes
   WebRTC —, schaltet das Spiel auf einen öffentlichen MQTT-Broker um. Ein
   Halbzug sind rund 40 Byte; das fällt beim Schach nicht auf. Der Broker
   bekommt nur Chiffrat zu sehen.

Der Schlüssel steht hinter dem `#` im Einladungslink. Dieser Teil einer URL
wird von keinem Browser an irgendeinen Server geschickt — weder an GitHub
Pages, noch an ein Relay, noch an den Broker.

Die Statuszeile oben zeigt jederzeit, welcher Weg gerade trägt:
`verbindung: direkt` oder `verbindung: relay`.

---

## Was drin ist

* **Retro-Optik** – Pixelfiguren (24×24, von Hand gesetzt und gespiegelt),
  Terminal-Statuszeile, kantige Rahmen, 8-Bit-Töne aus dem
  WebAudio-Oszillator. Keine Schriftart, kein Bild, kein CDN wird nachgeladen.
* **Drei Spielarten** – online über Link, gegen den Rechner (fünf Stufen),
  oder zu zweit am selben Gerät.
* **Tipps, an- und abschaltbar** – Bewertungsbalken, gelber Vorschlagspfeil,
  Warnung bei ungedeckten Figuren und Patzererkennung nach jedem Zug
  („Das war ein Fehler (−2,4)"). Knopf `tipps: an/aus` oder Taste `h`.
* **Schachuhr** – der Host führt sie. Wer die Verbindung verliert, verliert
  trotzdem Zeit; ein Reconnect über denselben Link stellt alles wieder her.
* **Der Host ist Schiedsrichter** – jeder Zug wird bei ihm mit chess.js
  geprüft. Ein manipulierter Gast-Client kann nicht schummeln. Umgekehrt
  vertraust du dem Host, so wie ihr euch beim Brett auch vertraut.

Tastatur: `f` dreht das Brett, `h` fragt einen Tipp an, `Esc` schließt Dialoge.

---

## Aufbauen – ein Schritt

Im Repo unter **Settings → Pages** als Source `Deploy from a branch` wählen,
Branch `main`, Ordner `/ (root)`, speichern. Nach ein bis zwei Minuten läuft
das Spiel unter

```
https://planschi-tech.github.io/chess/
```

Das war alles. Kein Backend, keine Anmeldung, keine Schlüssel einzutragen.

Die Engine ist 7,3 MB groß und liegt mit im Repo – das ist Absicht. Sie muss
vom selben Server kommen wie die Seite, sonst blockiert der Browser den
Web Worker. Git LFS brauchst du nicht, das Limit liegt bei 100 MB pro Datei.

---

## Spielen

`neue partie` → `online` → Farbe und Bedenkzeit wählen → `los`. Es erscheint
ein Link der Form `…/chess/#K7F2Q-8XQM4VZP2RTC`. Den schickst du dem Gegner.
Sobald er ihn öffnet, startet die Partie; wer den Raum angelegt hat, ist der
Host und bekommt die gewählte Farbe.

Der Link muss **vollständig** ankommen, samt dem Teil hinter dem Bindestrich —
das ist der Schlüssel. Manche Messenger kürzen lange Links in der Vorschau;
der Knopf `link kopieren` legt immer die ganze Adresse in die Zwischenablage.

Wer die Seite neu lädt oder das Handy sperrt, kommt über denselben Link an
denselben Platz zurück – der Browser merkt sich die Spielerkennung in
`localStorage`.

Solange der Host-Tab zu ist, ruht die Partie. Das ist der Preis dafür, dass
niemandes Server mitläuft.

---

## Was das kostet

Nichts. GitHub Pages ist für öffentliche Repos gratis, die Nostr-Relays und
der MQTT-Broker sind öffentliche Infrastruktur ohne Anmeldung, und im
Normalfall reden die beiden Browser ohnehin direkt miteinander.

---

## Testen

Zu zweit auf zwei Geräten testen ist der ehrlichste Weg. Für die Werkbank
gibt es drei Parameter:

```
?relay=wss://…      andere Nostr-Relays, kommagetrennt
?broker=wss://…     anderer MQTT-Broker
?fallback=1500      früher aufs Relay umschalten (Millisekunden)
```

Alle drei bleiben im Einladungslink erhalten, damit der Gast auf derselben
Infrastruktur landet. `?fallback=1` erzwingt praktisch den Relay-Weg — so
lässt sich der Rückfall prüfen, ohne das Netz zu manipulieren.

Lokal:

```bash
python3 -m http.server 8080
# http://127.0.0.1:8080/
```

Wichtig beim Testen am selben Rechner: zwei **getrennte** Browserprofile oder
ein Inkognito-Fenster nehmen. Zwei normale Tabs teilen sich den
`localStorage` und damit die Spielerkennung — der Host hält den zweiten Tab
dann für sich selbst und gibt ihm dieselbe Farbe.

---

## Aufbau der Dateien

```
index.html            alles: Optik, Brett, Netz, Spielleitung, Tipps
vendor/chess.js       Regelwerk (BSD-2)
vendor/trystero.js    WebRTC-Verabredung über Nostr (MIT)
vendor/mqtt.js        Relay-Rückfall, wird nur bei Bedarf nachgeladen (MIT)
engine/               Stockfish 18 lite, Single-Thread-WASM (GPLv3)
```

Warum der Single-Thread-Build: die Mehrkern-Variante braucht
`SharedArrayBuffer` und damit die Header `Cross-Origin-Opener-Policy` und
`Cross-Origin-Embedder-Policy`. GitHub Pages kann keine eigenen Header
setzen. Die Single-Thread-Version spielt trotzdem weit über Meisterstärke.

## Lizenzen

Stockfish steht unter der **GPLv3** (`engine/STOCKFISH-LICENSE-GPLv3.txt`).
Wenn du das Spiel öffentlich weitergibst, gilt das für das Gesamtwerk mit –
Quelltext offenlegen genügt, und der liegt bei GitHub Pages ohnehin offen.
chess.js steht unter BSD-2-Clause, Trystero und MQTT.js unter MIT.
