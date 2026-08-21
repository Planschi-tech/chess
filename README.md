# retro-chess

Online-Schach im Look eines X11-Dateimanagers von 1998. Zwei Geräte spielen
über einen Einladungslink, Stockfish gibt auf Wunsch Tipps auf Deutsch.
Kein Server, kein Konto, nichts zu deployen.

## Aufsetzen

Settings -> Pages -> Source `Deploy from a branch`, Branch `main`, Ordner
`/ (root)`. Nach ein bis zwei Minuten läuft es unter
`https://planschi-tech.github.io/chess/`. Das ist alles.

## Spielen

`neue partie` -> `online` -> Farbe und Bedenkzeit -> `los`. Es erscheint ein
Link der Form `…/chess/#K7F2Q-8XQM4VZP2RTC`. Den verschickst du; sobald der
Gegner ihn öffnet, geht es los.

Der Teil hinter dem Bindestrich ist der Schlüssel — der Link muss vollständig
ankommen. `link kopieren` legt immer die ganze Adresse in die Zwischenablage.

Daneben: gegen den Rechner (fünf Stufen) und zu zweit am selben Gerät.

Tasten: `f` dreht das Brett, `h` fragt einen Tipp an, `Esc` schließt Dialoge.
Der Knopf `Coco` schaltet auf eine rosa Farbwelt um, `tipps` blendet
Bewertung, Vorschlagspfeil und Patzerwarnung ein und aus.

## Wie die Verbindung entsteht

1. Trystero verabredet über öffentliche Nostr-Relays eine direkte
   WebRTC-Verbindung. Danach laufen die Züge von Gerät zu Gerät.
2. Klappt das binnen neun Sekunden nicht — strenges NAT, abgeschaltetes
   WebRTC —, übernimmt ein öffentlicher MQTT-Broker. Der sieht nur Chiffrat:
   die Nutzlast ist AES-GCM-verschlüsselt.

Der Schlüssel steht hinter dem `#` und wird deshalb von keinem Browser an
irgendeinen Server geschickt. Die Statuszeile zeigt `direkt` oder `relay`.

Die Spielleitung — Regeln, Uhr, Remis, Revanche — läuft im Browser des Hosts.
Ein manipulierter Gast kann nicht schummeln. Ist der Host-Tab zu, ruht die
Partie; das ist der Preis dafür, dass kein Server mitläuft.

## Testen

Zwei Geräte sind der ehrlichste Test. Für die Werkbank:

```
?relay=wss://…     andere Nostr-Relays, kommagetrennt
?broker=wss://…    anderer MQTT-Broker
?fallback=1        sofort aufs Relay, prüft den Rückfall
```

Alle drei bleiben im Einladungslink erhalten. Lokal:
`python3 -m http.server 8080`

Am selben Rechner zwei **getrennte** Profile oder ein Inkognito-Fenster
nehmen. Zwei normale Tabs teilen sich den `localStorage` und damit die
Spielerkennung — der Host hält den zweiten Tab dann für sich selbst.

## Dateien

```
index.html          Optik, Brett, Netz, Spielleitung, Tipps
vendor/chess.js     Regelwerk (BSD-2)
vendor/trystero.js  WebRTC über Nostr (MIT)
vendor/mqtt.js      Relay-Rückfall, wird nur bei Bedarf geladen (MIT)
engine/             Stockfish 18 lite, Single-Thread-WASM (GPLv3)
```

Die Engine liegt mit im Repo, weil sie vom selben Server kommen muss wie die
Seite. Der Single-Thread-Build, weil die Mehrkern-Variante
`SharedArrayBuffer` und eigene HTTP-Header braucht, die Pages nicht setzen
kann. Er spielt trotzdem weit über Meisterstärke.

## Lizenzen

Stockfish steht unter GPLv3, das gilt beim Weitergeben für das Gesamtwerk —
Quelltext offenlegen genügt, und bei Pages liegt er ohnehin offen. chess.js
BSD-2, Trystero und MQTT.js MIT.
