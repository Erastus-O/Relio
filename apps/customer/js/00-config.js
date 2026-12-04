/* App settings. Change these per environment. */
window.RELIO_CONFIG = {
  /** Which part of the platform this app is. Don't change. */
  surface: "customer",
  /** "demo" keeps everything in this browser, starting from the sample data in the design.
      "api" is for when the platform API is connected (see js/00-data-store.js and the README). */
  mode: "demo",
  apiUrl: "http://localhost:4000",
  /** The map on Find services (js/20b-customer-map.js). The defaults are free services that
      need no key. For production traffic, use a paid or self-hosted tile, geocoding and routing
      provider and put its addresses here; the screens don't change. */
  map: {
    /** Map tiles. {s} is a subdomain, {z}/{x}/{y} the tile, {r} "@2x" on sharp screens. */
    tiles: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    /** UK postcode search and lookup. */
    postcodes: "https://api.postcodes.io",
    /** Address and place search (Photon, built on OpenStreetMap). */
    places: "https://photon.komoot.io",
    /** Driving routes and times (OSRM). */
    routes: "https://router.project-osrm.org",
    /** Live positions of pros near the service location. In demo mode they're simulated.
        In API mode, set this to your real-time feed (a WebSocket URL); see LiveFeed in
        js/20b-customer-map.js for the messages it sends and expects. */
    liveFeed: "",
  },
};
