# Bastion

Strategiespiel im Stil von State.io: Gebiete erobern auf Fantasiekarten und auf 48 echten Karten von Aachen bis zur ganzen Welt, allein, online oder zu mehreren an einem Gerät. Läuft als Web-App auf iPhone und iPad, allein auch ohne Internet.

## Auf GitHub veröffentlichen

1. Auf github.com ein **öffentliches** Repository anlegen, z. B. `bastion`.
2. **Add file → Upload files** und alle Dateien aus der ZIP hochladen. Es gibt keine Unterordner, `.nojekyll` ist optional.
3. **Settings → Pages**: „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, speichern.
4. Nach etwa einer Minute läuft das Spiel unter `https://<dein-name>.github.io/bastion/`.
5. Die Adresse in **Safari** öffnen, Teilen → **Zum Home-Bildschirm**.

Beim Umstieg von einer älteren Version: alle Dateien ersetzen. `kreise.js` und ein alter Ordner `icons` können gelöscht werden.

## Spielarten

- **Tutorial:** 15 kurze Schritte auf einer Übungskarte, jederzeit im Menü wiederholbar. Beim allerersten Start wird es angeboten.
- **Fantasiekarten:** jedes Level eine neue Landkarte.
- **Länder:** 48 Karten, jede mit eigenen Runden. Angefangene Runden werden gesichert.
  - Daheim: Deutschland (401 Kreise), Aachen (34 statistische Bezirke)
  - Europa: Österreich, Schweiz, Benelux, Frankreich, Italien, Spanien, Portugal, Großbritannien, Irland, Norwegen, Schweden, Finnland, Polen, Tschechien, Ungarn, Rumänien, Bulgarien, Kroatien, Serbien, Griechenland, Türkei, Ukraine, Russland
  - Amerika: USA, Mexiko, Brasilien, Argentinien, Chile, Kolumbien, Peru
  - Asien und Ozeanien: Japan, Südkorea, China, Indien, Iran, Thailand, Vietnam, Indonesien, Australien und Neuseeland
  - Afrika: Ägypten, Nigeria
  - Kontinente: Europa, Nordamerika, Afrika, Asien, Welt
- **Tageskarte:** für alle am selben Tag dieselbe Karte, zum Wochenende hin schwerer.
- **Freies Spiel:** Karte, Zahl und Stärke der Gegner selbst wählen.
- **Mehrspieler online:** eine Person erstellt einen Raum, die anderen kommen per QR-Code, Link oder vierstelligem Code dazu (bis zu 4).
- **Mehrspieler an einem Gerät:** geteilter Bildschirm für 2 bis 4 Personen. Die obere Hälfte ist gedreht, damit man sich gegenübersitzen kann (in der Pause umschaltbar).
- Im Mehrspieler: jeder gegen jeden oder gemeinsam gegen die KI.

## Einstellungen vor jeder Runde

- **Stärke der KI**
  - Leicht: langsam und zurückhaltend
  - Mittel: wird mit jedem Level und jeder Runde stärker
  - Schwer: schneller, aggressiver, mehr Nachschub
  - Extrem: kein Bonus auf Truppen oder Nachschub, dafür rechnet sie voraus. Sie kennt die Ankunft aller sichtbaren Truppen, schickt nur so viel wie nötig, lässt Angriffe gleichzeitig eintreffen, verstärkt rechtzeitig und schlägt zu, wenn jemand geschwächt ist.
- **Gegner:** Anzahl von 1 bis 8. Ein Tipp auf ein Gesicht tauscht den Gegner aus.
- **Mehr Einstellungen:** Tempo, 1, 3 oder 5 Startgebiete für alle, Stärke der neutralen Gebiete, Mobilmachung. Im freien Spiel und im Mehrspieler auch das Siegziel (alle, 75 % oder 50 % der Gebiete).

Die Auswahl wird gemerkt. Die Farbe der Krone in der Länderliste zeigt die höchste besiegte Stufe (Schwarz = Extrem). Die Tageskarte hat feste Einstellungen, damit sie für alle gleich ist.

## Regeln

- Von einer eigenen Basis auf ein Ziel ziehen schickt Truppen. Über mehrere eigene Basen wischen ergibt einen gemeinsamen Angriff. Das ganze Gebiet zählt als Ziel.
- Oder erst Basis, dann Ziel antippen. Doppeltipp wählt alle eigenen Basen im Bild.
- Der Knopf unten links wechselt zwischen allen und der Hälfte der Truppen.
- Kästchen in der Basis zeigen den Nachschub: 1 = 0,45/s, 2 = 0,75/s, 3 = 1,1/s, 4 = 1,5/s. Der schwarze Ring zeigt den Füllstand.
- Verteidiger sind im Vorteil: Ein Angreifer zieht bei kleinen Basen 1/1,15, bei mittleren 1/1,3 und bei Festungen 1/1,55 Verteidiger ab.
- Truppen, die sich unterwegs begegnen, vernichten sich.
- Länderkarten: Volle Gebiete ohne Feindkontakt geben Truppen von selbst Richtung Front weiter (gilt für alle). Hältst du mehr als 25 % der Gebiete, werden die Gegner schrittweise schwächer (nicht auf der Stufe Extrem).
- Allein gewinnst du auf Länderkarten erst mit allen Gebieten. Im Mehrspieler gewinnt, wer übrig bleibt oder das Siegziel erreicht.

## Ortsnamen auf Fantasiekarten

Jeder Name entsteht aus einem Anfang (79) und einer Endung (91), beide passend zum Gelände:

- Meer: -hafen, -siel, -wiek, -koog, -huk, -förde · See: -see, -maar, -woog, -lanke, -wörth, -brück · Insel: -oog, -holm, -werder, -hallig
- Gebirge: -stein, -kogel, -joch, -klamm, -tobel · Anhöhe: -berg, -bühl, -leite, -egg, -lehn · Wald: -hain, -loh, -horst, -strut, -reuth
- Ebene: -feld, -anger, -brink, -wang, -esch, -fenn · Festung: -burg, -warte, -feste, -zwing · überall: -heim, -büttel, -stedt, -leben, -trup, -beuren

Nord, Süd, West und Ost gibt es nur am jeweiligen Kartenrand. Namen mit Bezug zur NS-Zeit sind gesperrt. Die Listen stehen in `app.js` unter `NAME_A`, `NAME_B` und `NAME_NO`.

## Mobilmachung

Die gelbe Fahne unten rechts verlegt alle Truppen aus dem Hinterland in die Grenzgebiete.

- Grenze heißt: Gebiete neben einem Gegner. Ohne Feindkontakt sind es die Gebiete neben neutralem Land.
- Je Gebiet bleiben 3 Truppen als Wache. Wo viel Feind steht, ziehen mehr Truppen hin.
- Grenzgebiete dürfen danach 20 Sekunden lang über ihr Limit hinaus voll sein.
- Zum ersten Mal nach 15 Sekunden verfügbar, danach 45 Sekunden Abklingzeit. Vor der Runde einstellbar: aus, alle 45 oder alle 20 Sekunden.
- Gilt in allen Modi, am geteilten Bildschirm hat jede Ansicht ihre eigene Fahne. Ab der Stufe Mittel macht auch die KI mobil. Angrenzende Spieler werden gewarnt (nicht am geteilten Bildschirm).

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

Nach eigenen Änderungen in `sw.js` die Zahl in `const CACHE = 'bastion-v15'` erhöhen. Die App lädt dann beim nächsten Öffnen alles neu und übernimmt es im Hauptmenü von selbst.

## Kartendaten

- **Deutschland:** VG250, © [BKG](https://www.bkg.bund.de) (2021) [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sgx.geodatenzentrum.de/web_public/Datenquellen_vg_nuts.pdf). Verändert: vereinfacht, kleine Inseln weggelassen, Stand 2026 (Eisenach im Wartburgkreis, Hanau kreisfrei).
- **Aachen:** Statistische Bezirke, © [Stadt Aachen](https://offenedaten.aachen.de/dataset/statistische-bezirke-grenzen), Fachbereich Geoinformation und Bodenordnung, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0). Verändert: vereinfacht.
- **Österreich:** Statistik Austria – data.statistik.gv.at, aufbereitet von [Flooh Perlot](https://github.com/ginseng666/GeoJSON-TopoJSON-Austria), Stand 2021, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de). Verändert: vereinfacht.
- **Alle anderen:** [Natural Earth](https://www.naturalearthdata.com), gemeinfrei. Vereinfacht, Grenzen der Länder- und Kontinentkarten nach deutscher Sicht, die Krim gehört zur Ukraine. Bei den übrigen Ländern gilt die Einteilung von Natural Earth, die nicht immer dem neuesten Stand entspricht (z. B. Norwegen, Vietnam). Sehr kleine Gebiete sind zusammengefasst (z. B. Paris mit Nachbar-Départements, Brasília bei Goiás) oder fehlen (kleine Inselstaaten). Alaska, Hawaii, die Kanaren, Okinawa, Madeira, die Azoren und Neuseeland sind versetzt oder in anderer Größe eingezeichnet.

Die Quellenhinweise in der App müssen sichtbar bleiben.
