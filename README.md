# Bastion

Strategiespiel im Stil von State.io – ohne Shop, Skins oder Werbung, dafür mit härteren Kämpfen. Heller Neobrutalismus-Look, läuft komplett offline als Web-App auf dem iPhone.

## Auf GitHub veröffentlichen

1. Auf github.com ein neues **öffentliches** Repository anlegen, z. B. `bastion`.
2. **Add file → Upload files** und alle Dateien hochladen (es gibt keine Unterordner, `.nojekyll` ist optional). `index.html` muss direkt im Hauptverzeichnis liegen.
3. **Settings → Pages**: unter *Build and deployment* „Deploy from a branch“, Branch `main`, Ordner `/ (root)` wählen, speichern.
4. Nach ca. 1 Minute ist das Spiel erreichbar unter `https://<dein-name>.github.io/bastion/`.

## Auf den iPhone-Homescreen

1. Die Adresse in **Safari** öffnen.
2. Teilen-Symbol → **Zum Home-Bildschirm** → Hinzufügen.
3. Vom Homescreen starten: Vollbild ohne Browserleiste, funktioniert auch offline.

## Modi

- **Zufallskarte:** jede Runde eine neue Landkarte, Schwierigkeit steigt pro Level.
- **Deutschland:** alle 294 Landkreise und 107 kreisfreien Städte (Stand 2026) sind je ein Gebiet, dazu 8 Gegner. Du gewinnst erst, wenn dir alle 401 Kreise gehören, auch die neutralen. Verloren hast du, wenn dir kein Kreis und keine Truppe mehr bleibt. Pausieren oder Verlassen der App speichert die Runde.

## Regeln im Deutschland-Modus

- Die echte Fläche bestimmt die Produktion: unter 300 km² = 1 Kästchen, unter 900 km² = 2, unter 1500 km² = 3, darüber 4.
- Kreisfreie Städte sind Festungen.
- Als Ziel zählt der ganze Kreis, nicht nur die Basis.
- Doppeltipp auf eine eigene Basis wählt alle eigenen Basen im Bild. Danach ein Ziel antippen oder von einer gewählten Basis aus ziehen.
- Nachschub: Volle Kreise ohne Feindkontakt geben Truppen automatisch Richtung Front weiter. Das gilt für alle Parteien.
- Hältst du mehr als 25 % der Kreise, werden die Gegner schrittweise langsamer und bekommen weniger Nachschub. So lassen sich auch die letzten Kreise erobern.
- Die Leiste unten zeigt den Anteil der Kreise.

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

## Haptik und Ton

- **iPhone ab iOS 26.5:** Impuls bei Tipps (Knöpfe, Basis auswählen, Ziel antippen). Beim Ziehen und bei Eroberungen lässt Apple in Web-Apps keine Impulse mehr zu, dort gibt es Ton und Animation.
- **iPhone mit iOS 18 bis 26.4:** zusätzlich beim Ziehen und kurz nach einer Berührung.
- **Android:** eigene Vibrationsmuster für alle Ereignisse.
- Beides lässt sich im Hauptmenü und in der Pause abschalten.

## Spielregeln

- Ziehe von einer blauen Basis auf ein Ziel: alle Truppen der Basis marschieren los.
- Wische über mehrere eigene Basen und lass auf dem Ziel los, um gemeinsam anzugreifen.
- Alternativ: eigene Basis antippen, dann Ziel antippen.
- Die Karte ist größer als der Bildschirm: auf freier Fläche wischen zum Verschieben, mit zwei Fingern zoomen. Der Knopf oben rechts wechselt zwischen Gesamtansicht und deiner Basis. Ziehst du einen Angriff an den Bildschirmrand, scrollt die Karte mit.
- Jede Basis gehört zu einem Gebiet. Gebiete gibt es in vier Größen: je größer das Gebiet, desto mehr Truppen bringt es hervor (Kästchen in der Basis: 1 = 0,45/s, 2 = 0,75/s, 3 = 1,1/s, 4 = 1,5/s).
- Die Basisgröße bestimmt dagegen Kapazität (schwarzer Ring = Füllstand) und Verteidigung. Neutrale (weiße) Basen wachsen nicht.
- **Verteidigerbonus:** Ein Angreifer zieht bei kleinen Basen nur 1/1,15, bei mittleren 1/1,3 und bei Festungen (gestrichelter Ring) 1/1,55 Verteidiger ab.
- Gegnerische Truppen, die sich unterwegs begegnen, vernichten sich gegenseitig.
- Die Leiste unten zeigt die Gesamtstärke aller Parteien.
- Jede Runde hat eine neu erzeugte Landkarte in einer von fünf Farbwelten; die Gebiete färben sich in der Farbe ihres Besitzers.
- Mit jedem Level: mehr Gegner (auf der Zufallskarte 2 bis 7 Gegner), schnellere und klügere KI, die gezielt verteidigt, mehrere Basen kombiniert und bevorzugt dich angreift.

## Updates

Nach Änderungen an den Dateien in `sw.js` die Zeile `const CACHE = 'bastion-v9'` hochzählen, damit das iPhone die neue Version lädt. Die App zeigt das Update beim übernächsten Start.

## Kartendaten

Kreisgrenzen in `kreise.js`: © [BKG](https://www.bkg.bund.de) (2021) [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sgx.geodatenzentrum.de/web_public/Datenquellen_vg_nuts.pdf). Daten verändert: Grenzen vereinfacht, kleine Inseln weggelassen, Eisenach dem Wartburgkreis zugeschlagen (seit 2021), Hanau als kreisfreie Stadt herausgelöst (seit 2026). Der Quellenvermerk muss sichtbar bleiben.
