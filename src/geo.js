// ============================================================================
// GEO — conversioni tra metri locali (pianta tangente) e lng/lat.
// Approssimazione equirettangolare centrata su un'origine: precisa a
// sufficienza per un'area di gioco di pochi km.
// Convenzione assi locali: x = est (metri), y = nord (metri).
// ============================================================================

const EARTH_RADIUS_M = 6378137;

class GeoOrigin {
  constructor(lng, lat) {
    this.setOrigin(lng, lat);
  }

  setOrigin(lng, lat) {
    this.lng0 = lng;
    this.lat0 = lat;
    const latRad = (lat * Math.PI) / 180;
    this.metersPerDegLat =
      (Math.PI / 180) * EARTH_RADIUS_M; // ~111320 m per grado di latitudine
    this.metersPerDegLng = this.metersPerDegLat * Math.cos(latRad);
  }

  // metri locali (est, nord) -> [lng, lat]
  toLngLat(x, y) {
    const lng = this.lng0 + x / this.metersPerDegLng;
    const lat = this.lat0 + y / this.metersPerDegLat;
    return [lng, lat];
  }

  // [lng, lat] -> metri locali (est, nord)
  toLocal(lng, lat) {
    const x = (lng - this.lng0) * this.metersPerDegLng;
    const y = (lat - this.lat0) * this.metersPerDegLat;
    return [x, y];
  }
}

window.GeoOrigin = GeoOrigin;
