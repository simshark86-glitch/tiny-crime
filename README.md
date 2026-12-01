# Tiny Crime

Gioco di guida nel browser: un'auto 3D sulle mappe vere di Mapbox, con fisica,
collisioni con i palazzi, traffico, pedoni, polizia, missioni e navigatore GPS.

Versione 0.3.0.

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
| H | clacson |
| C | cambia visuale |
| M | mappa, ricerca e percorso GPS |
| P / Esc | pausa e menu |
| N | audio sì / no |
| R | rimette l'auto alla partenza |
| F | abbandona la missione |

Funziona anche con joystick e volanti (Gamepad API) e con i comandi sullo
schermo su telefono e tablet.

## Tecnica

- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/) 3.35.3, stile Standard
- [Three.js](https://threejs.org/) 0.149.0 per l'auto e gli altri oggetti 3D
- Suoni generati con Web Audio, senza file audio
- Nessuna dipendenza da installare: solo file statici
