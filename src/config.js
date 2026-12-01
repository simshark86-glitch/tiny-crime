// ============================================================================
// CONFIGURAZIONE
// ============================================================================
// Token Mapbox pubblico (pk.xxxxx): in src/token.js, vedi sotto.
window.GAME_CONFIG = {
  VERSION: "0.6.0",

  // Il token NON sta qui: si legge da src/token.js, file locale escluso da git
  // (copia src/token.example.js). Nel container Docker lo scrive l'avvio dalla
  // variabile MAPBOX_TOKEN.
  MAPBOX_TOKEN: window.MAPBOX_TOKEN_LOCALE || "INSERISCI_IL_TUO_TOKEN",

  // Punto di partenza (lng, lat). Default: centro di Milano, zona con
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

  // Prima persona: Mapbox non porta la telecamera sotto ~4,45 m da terra
  // (misurato: qualunque quota più bassa viene alzata a quel valore).
  FIRST_EYE_M: 4.5,
  FIRST_LOOK_AHEAD_M: 45,

  // Dall'alto.
  ZOOM: 19.3,
  PITCH: 58,

  // Stile mappa Mapbox — "Standard" v3: edifici 3D realistici, materiali,
  // luce ed etichette dei monumenti (quello con la "Milan Cathedral" bella).
  MAP_STYLE: "mapbox://styles/mapbox/standard",
};
