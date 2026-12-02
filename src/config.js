// ============================================================================
// CONFIGURAZIONE
// ============================================================================
// Token Mapbox pubblico (pk.xxxxx): in src/token.js, vedi sotto.
window.GAME_CONFIG = {
  VERSION: "1.0.0",

  // Il token NON sta qui: si legge da src/token.js, file locale escluso da git
  // (copia src/token.example.js). Nel container Docker lo scrive l'avvio dalla
  // variabile MAPBOX_TOKEN.
  MAPBOX_TOKEN: window.MAPBOX_TOKEN_LOCALE || "INSERISCI_IL_TUO_TOKEN",

  // Punto di partenza se il browser non dà la posizione (lng, lat): centro di Milano, zona con
  // griglia stradale densa e tanti edifici per guidare e scontrarsi.
  START_LNG: 9.1900,
  START_LAT: 45.4642,
  START_HEADING_DEG: 0,

  // Visuale iniziale: "terza" (dietro l'auto), "prima" (dal posto di guida)
  // o "alto" (dall'alto, sempre orientata a nord). Si cambia col tasto C.
  CAMERA_DEFAULT: "terza",

  // Terza persona: la telecamera sta dietro l'auto e gira con lei.
  THIRD_ZOOM: 20.2,
  THIRD_PITCH: 70,
  THIRD_AHEAD_M: 7, // punto inquadrato davanti all'auto, in metri

  // Prima persona: occhi all'altezza di chi guida (metri da terra), per mezzo.
  // Con la telecamera "libera" Mapbox non scende sotto ~4,45 m; con jumpTo e
  // inclinazione a 85° sì (misurato in 3.35.3: 1,55 m a zoom 22).
  FIRST_EYE_M: { utilitaria: 1.2, sportiva: 1.05, furgone: 1.95, fuoristrada: 1.6, moto: 1.45 },
  FIRST_PITCH: 85, // il massimo di Mapbox: l'orizzonte resta poco sopra il centro

  // Dall'alto.
  ZOOM: 19.3,
  PITCH: 58,

  // Stile mappa Mapbox — "Standard" v3: edifici 3D realistici, materiali,
  // luce ed etichette dei monumenti (quello con la "Milan Cathedral" bella).
  MAP_STYLE: "mapbox://styles/mapbox/standard",
};
