# Rezervace školní techniky

Webová aplikace pro evidenci a rezervaci školní techniky učiteli:
- **10× VR brýle Meta Quest 3** (`VR-01` – `VR-10`)
- **10× Google Tablet** (`TAB-01` – `TAB-10`)
- **15× Notebook** (`NB-01` – `NB-15`)

## Funkce
- Výběr konkrétních kusů techniky s kontrolou dostupnosti ve zvoleném termínu (*Půjčeno od* – *Vrátí do*).
- Rychlý výběr volných kusů (+1, +5, zrušit výběr).
- Evidence učitele (jméno, e-mail, účel / třída) a hlídání kolizí rezervací v databázi SQLite.
- Přehled rezervací s filtrováním podle stavu (*Aktivní*, *Vrácené*, *Zrušené*), vyhledáváním a zvýrazněním rezervací po termínu.
- Jednoduché vrácení nebo zrušení rezervace a správa techniky (přidání dalších kusů, přepínání do servisu).

## Požadavky a spuštění
- **Node.js 22+** (využívá vestavěný modul `node:sqlite`)

```bash
npm install
npm start
```

Aplikace běží na `http://localhost:3000`.

## Testy

```bash
npm test
```
