# Madrid 2026 · Reiseplan & totale Sonnenfinsternis

Interaktive, deutschsprachige Reiseplanung für **9.–14. August 2026** mit:

- Karte und Tagesfiltern
- vollständigem Zeitplan inklusive Essen, Transfers und freien Zeitfenstern
- Unterkunftsbasis in **Calle Laguna del Marquesado 11, Villaverde**
- geprüftem Totalitätsstandort in **Guadalajara**
- Budgetrahmen pro Person
- Telegram-Bot, der `data/itinerary.json` direkt über die GitHub API aktualisiert

## Website

Nach Aktivierung von GitHub Pages:

**https://brutozbrutaloz.github.io/madrid-eclipse-trip/**

Die Website ist statisch. Alle Inhalte kommen aus [`data/itinerary.json`](data/itinerary.json). Ein Commit auf `main` löst den nächsten Pages-Build aus.

## Wichtige Finsternis-Entscheidung

Der Hauptstandort ist **Parque Fuente de la Niña in Guadalajara**. Laut offiziellem IGN-Visualisierer gilt dort:

- partielle Phase ab **19:36:18 CEST**
- Totalität **20:31:16–20:32:23 CEST**
- Dauer **1 Minute 7 Sekunden**
- Sonnenhöhe nur **7,08°** – freie Sicht nach West-Nordwest ist entscheidend

Cercedilla wurde bewusst verworfen: Es liegt geometrisch in der Totalitätszone, aber das offizielle IGN-Geländeprofil meldet die Sonne am Maximum als verdeckt.

> Fahrpläne, Öffnungszeiten, Wetter und Preise kurz vor dem jeweiligen Tag erneut prüfen. Für die Sonnenbeobachtung nur eine unbeschädigte, ISO-12312-2-konforme Finsternisbrille verwenden.

## Telegram-Bot

Der Bot liegt als Cloudflare Worker unter [`worker/`](worker/). Cloudflare Workers genügt für dieses kleine private Bot-Webhook üblicherweise im kostenlosen Tarif. Schreibzugriff ist auf freigegebene Telegram-IDs begrenzt.

### Befehle

```text
/plan
/today
/list 2026-08-12
/add DATUM|START|ENDE|TITEL|ORT|NOTIZ|KOSTEN|LAT|LON
/edit ID|START|ENDE|TITEL|ORT|NOTIZ|KOSTEN|LAT|LON
/delete ID
/help
```

Beispiel:

```text
/add 2026-08-13|16:00|17:00|Kaffeepause|Lavapiés|Spontan entschieden|4|40.40845|-3.70066
```

### Einmalige Einrichtung

Voraussetzungen: Node.js 20+, ein Telegram-Bot von [@BotFather](https://t.me/BotFather), ein GitHub Fine-grained Token mit **Contents: Read and write** ausschließlich für dieses Repository sowie ein kostenloses Cloudflare-Konto.

```bash
cd worker
npm install
npx wrangler login

npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put TELEGRAM_ALLOWED_USER_IDS
npx wrangler secret put GITHUB_TOKEN

npm run deploy
```

`TELEGRAM_ALLOWED_USER_IDS` ist eine kommagetrennte Liste, z. B. `12345678,98765432`. Die eigene ID liefert etwa [@userinfobot](https://t.me/userinfobot). `TELEGRAM_WEBHOOK_SECRET` ist eine selbst gewählte zufällige Zeichenfolge.

Nach dem Deploy die ausgegebene Worker-URL verwenden:

```bash
export TELEGRAM_BOT_TOKEN='…'
export TELEGRAM_WEBHOOK_SECRET='…'
export WORKER_URL='https://madrid-eclipse-telegram-bot.<subdomain>.workers.dev'
npm run webhook
```

Danach im Bot `/plan` und `/list 2026-08-12` testen. Änderungen werden als Commit auf `main` geschrieben und anschließend von GitHub Pages veröffentlicht.

## Lokal testen

```bash
python3 tests/test_contracts.py
cd worker && npm test
cd .. && python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Ein lokaler Server ist nötig, weil Browser `data/itinerary.json` bei direktem Öffnen über `file://` oft blockieren.

## Datenmodell

Jedes Ereignis hat eine stabile `id`, ein Zeitfenster, Kosten, Koordinaten und einen Typ. Die Karte zeigt Nummern passend zum Tagesplan. Durchgezogene Linien sind schematische Fußwege; gestrichelte Linien stehen für Bahn/ÖPNV und ersetzen keine Live-Navigation.
