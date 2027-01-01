// Offline only, with ?offline=1 in the address: the app then never asks the internet for map data. Every tile, height and
// map object comes from the files in public/ (public/offline/ holds the mirror: docs/offline.md), and a tile the mirror
// lacks is a coarser patch in the scene, not a request. Without it a mirrored tile still wins over its server.
export const OFFLINE_ONLY = typeof location !== 'undefined' && new URLSearchParams(location.search).has('offline');
