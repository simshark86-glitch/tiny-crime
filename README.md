# Tiny Crime

Gioco di guida nel browser: un'auto 3D sulle mappe vere di Mapbox, con fisica,
collisioni con i palazzi, traffico, pedoni, polizia, missioni e navigatore GPS.
Cinque mezzi (utilitaria, sportiva, furgone, fuoristrada 4x4, moto), danni,
benzina, soldi e livelli del gioco, cartoline dei monumenti, si può scendere a
piedi, con 100 cose da fare (panchine, bar, corse, consegne, caccia al tesoro,
bus e tram, bici, sfide del giorno), e prendere un'altra auto.

Versione 1.1.0.

## Cosa serve

Un token **pubblico** Mapbox (inizia con `pk.`), da
<https://account.mapbox.com/access-tokens/>. Il token non è nel repository.

Il gioco fa richieste a Mapbox (mappa, percorsi, ricerca degli indirizzi), che
contano sulla quota del tuo account.

## Avvio con Docker

```bash
cp .env.example .env
```

Scrivi il token in `.env` (`MAPBOX_TOKEN=pk....`), poi:

```bash
docker compose up -d --build
```

Il gioco è su <http://localhost:8733>. Per fermarlo:

```bash
docker compose down
```

## Avvio senza Docker

```bash
cp src/token.example.js src/token.js
```

Scrivi il token in `src/token.js`, poi:

```bash
python3 server.py
```

Il gioco è su <http://localhost:8732>.

## Comandi

| Tasto | Azione |
|---|---|
| W / ↑ | accelera |
| S / ↓ | freno, da fermi retromarcia |
| A D / ← → | sterza |
| Spazio | freno a mano |
| G | cambio automatico / manuale (X su, Z giù) |
| Q / E | frecce (insieme: quattro frecce) |
| L | regolatore di velocità (freno o L per toglierlo) |
| + / − | regolatore acceso: 5 km/h in più o in meno |
| K | modalità foto (nasconde l'interfaccia e ferma il mondo) |
| Trascina col mouse | gira la telecamera attorno all'auto (terza persona) |
| Y (tenuto) | guarda indietro |
| , / . (tenuti) | guarda a sinistra / a destra |
| Rotella | avvicina o allontana la telecamera (terza persona) |
| Maiuscole (in auto) | nitro |
| U (in auto) | aggancia / sgancia il rimorchio (furgone e fuoristrada, da fermi) |
| O (in auto) | modalità di gioco: prova 0-100, esame, demolizione, storia, relax, sfide, gare con fantasma |
| \\ (sotto Esc) | replay degli ultimi 30 secondi |
| 8 / 9 | salva una foto / registra un video |
| Ò | radio (cambia stazione o la spegne) |
| À | schermo intero |
| J | fari automatici / spenti |
| I | motore acceso / spento (da fermi) |
| H | clacson |
| C | cambia visuale |
| M | mappa, ricerca e percorso GPS |
| P / Esc | pausa e menu |
| N | audio sì / no |
| R | ripara l'auto e la rimette sulla strada più vicina (capovolta: in piedi lì) |
| Maiuscole + R | torna alla partenza |
| Invio | riprova la missione appena fallita |
| B | riavvolge gli ultimi 5 secondi |
| V | scendi a piedi / sali (anche su un'altra auto ferma) |
| Maiuscole | a piedi: corri (finché c'è fiato) |
| Spazio (a piedi) | salta, scavalca ostacoli bassi |
| O (a piedi) | taccuino: attività, gesti, zaino, trasporti, sfide, le 100 cose |
| F / U (a piedi) | interagisci con la cosa più vicina (panchina, negozio, bici, bus...) |
| 1–9, 0 (a piedi) | scegli nel taccuino, chiudi |
| T | telemetria |
| F | abbandona la missione |

Funziona anche con joystick e volanti (Gamepad API) e con i comandi sullo
schermo su telefono e tablet.

## Tecnica

- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/) 3.35.3, stile Standard
- [Three.js](https://threejs.org/) 0.149.0 per l'auto e gli altri oggetti 3D
- Suoni generati con Web Audio, senza file audio
- Salite dalle curve di livello vettoriali di Mapbox (mapbox-terrain-v2, ogni 10 m)
- Soldi, livello, danni e benzina sono del gioco e restano nel browser (localStorage)
- Nessuna dipendenza da installare: solo file statici
