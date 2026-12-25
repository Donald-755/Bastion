# Bastion

Strategiespiel im Stil von State.io: Gebiete erobern auf Fantasiekarten und auf 13 echten Karten, allein, online oder zu mehreren an einem Gerät. Läuft als Web-App auf iPhone und iPad, allein auch ohne Internet.

## Auf GitHub veröffentlichen

1. Auf github.com ein **öffentliches** Repository anlegen, z. B. `bastion`.
2. **Add file → Upload files** und alle Dateien aus der ZIP hochladen. Es gibt keine Unterordner, `.nojekyll` ist optional.
3. **Settings → Pages**: „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, speichern.
4. Nach etwa einer Minute läuft das Spiel unter `https://<dein-name>.github.io/bastion/`.
5. Die Adresse in **Safari** öffnen, Teilen → **Zum Home-Bildschirm**.

Beim Umstieg von einer älteren Version: alle Dateien ersetzen. `kreise.js` und ein alter Ordner `icons` können gelöscht werden.

## Spielarten

- **Fantasiekarten:** jedes Level eine neue Landkarte.
- **Länder:** Deutschland (401 Kreise), Österreich, Schweiz, Frankreich, Italien, Spanien, Großbritannien, Türkei, USA, Brasilien, Japan, Europa und die Welt. Jede Karte hat eigene Runden, angefangene Runden werden gesichert.
- **Tageskarte:** für alle am selben Tag dieselbe Karte, zum Wochenende hin schwerer.
- **Freies Spiel:** Karte, Zahl und Stärke der Gegner selbst wählen.
- **Mehrspieler online:** eine Person erstellt einen Raum, die anderen kommen per QR-Code, Link oder vierstelligem Code dazu (bis zu 4).
- **Mehrspieler an einem Gerät:** geteilter Bildschirm für 2 bis 4 Personen. Die obere Hälfte ist gedreht, damit man sich gegenübersitzen kann (in der Pause umschaltbar).
- Im Mehrspieler: jeder gegen jeden oder gemeinsam gegen die KI.

## Regeln

- Von einer eigenen Basis auf ein Ziel ziehen schickt Truppen. Über mehrere eigene Basen wischen ergibt einen gemeinsamen Angriff. Das ganze Gebiet zählt als Ziel.
- Oder erst Basis, dann Ziel antippen. Doppeltipp wählt alle eigenen Basen im Bild.
- Der Knopf unten links wechselt zwischen allen und der Hälfte der Truppen.
- Kästchen in der Basis zeigen den Nachschub: 1 = 0,45/s, 2 = 0,75/s, 3 = 1,1/s, 4 = 1,5/s. Der schwarze Ring zeigt den Füllstand.
- Verteidiger sind im Vorteil: Ein Angreifer zieht bei kleinen Basen 1/1,15, bei mittleren 1/1,3 und bei Festungen 1/1,55 Verteidiger ab.
- Truppen, die sich unterwegs begegnen, vernichten sich.
- Länderkarten: Volle Gebiete ohne Feindkontakt geben Truppen von selbst Richtung Front weiter (gilt für alle). Hältst du mehr als 25 % der Gebiete, werden die Gegner schrittweise schwächer.
- Allein gewinnst du auf Länderkarten erst mit allen Gebieten. Im Mehrspieler gewinnt, wer übrig bleibt.

## Gegner

| Farbe | Name | Eigenschaft |
|---|---|---|
| Rot | Brutus | greift sofort und pausenlos an, deckt sich kaum |
| Orange | Greta Gold | +30 % Nachschub, will die reichsten Gebiete |
| Lila | Viktor Plan | schlägt mit vielen Basen gleichzeitig zu |
| Grün | Mauer-Mia | +30 % Verteidigung, hält jede Basis |
| Pink | Nina Langfinger | schnappt sich Basen, sobald sie leer stehen |
| Türkis | Flitz | Truppen marschieren 50 % schneller |
| Braun | Bodo Beton | +50 % Kapazität, liebt Festungen |
| Schiefer | Rita Rache | jagt den, der sie zuletzt angegriffen hat |

## Mehrspieler: Technik

Die Geräte verbinden sich direkt miteinander (WebRTC), das Gerät des Gastgebers rechnet die Partie. Ein öffentlicher Server von [PeerJS](https://peerjs.com) vermittelt nur den Raumcode. Am zuverlässigsten klappt es im selben WLAN. In Mobilfunk- oder Firmennetzen kann die direkte Verbindung scheitern, dann hilft das Spiel an einem Gerät. Bricht eine Verbindung ab, übernimmt die KI, bis die Person zurück ist. Verlässt der Gastgeber die App, pausiert die Partie für alle.

## Haptik

- **iPhone ab iOS 26.5:** Impuls nur bei echten Tipps (Knöpfe, Basis wählen, Ziel antippen).
- **iOS 18 bis 26.4:** zusätzlich beim Ziehen und kurz nach einer Berührung.
- **Android:** Vibrationsmuster für alle Ereignisse.

## Dateien

`index.html` Seite und Aussehen · `app.js` Spiel · `karten.js` Karten · `lib.js` PeerJS und QR-Code (Lizenztexte am Dateianfang) · `sw.js` Offline-Speicher · `manifest.json` und Bilder für den Home-Bildschirm

Nach eigenen Änderungen in `sw.js` die Zahl in `const CACHE = 'bastion-v10'` erhöhen. Die App lädt dann beim nächsten Öffnen alles neu und übernimmt es im Hauptmenü von selbst.

## Kartendaten

- **Deutschland:** VG250, © [BKG](https://www.bkg.bund.de) (2021) [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sgx.geodatenzentrum.de/web_public/Datenquellen_vg_nuts.pdf). Verändert: vereinfacht, kleine Inseln weggelassen, Stand 2026 (Eisenach im Wartburgkreis, Hanau kreisfrei).
- **Österreich:** Statistik Austria – data.statistik.gv.at, aufbereitet von [Flooh Perlot](https://github.com/ginseng666/GeoJSON-TopoJSON-Austria), Stand 2021, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de). Verändert: vereinfacht.
- **Alle anderen:** [Natural Earth](https://www.naturalearthdata.com), gemeinfrei. Vereinfacht, Grenzen der Europa- und Weltkarte nach deutscher Sicht. Sehr kleine Gebiete sind zusammengefasst (z. B. Paris mit Nachbar-Départements, Brasília bei Goiás) oder fehlen (kleine Inselstaaten). Alaska, Hawaii, die Kanaren und Okinawa sind versetzt eingezeichnet.

Die Quellenhinweise in der App müssen sichtbar bleiben.
