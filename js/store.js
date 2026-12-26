/* ============================================================================
 * store.js — Native disk JSON persistence (Electron) + localStorage fallback
 * ============================================================================ */
(function (global) {
  'use strict';

  const FALLBACK_KEY = 'ravenfall_player_state_v1';

  const DEFAULT_DATA = {
    settings: {
      volume: 0.85,
      eqPreset: 'flat',
      eqGains: [0, 0, 0, 0, 0],
      seekStep: 5,
      sidebarOpen: true,
      sidebarWidth: 310,
      lastTrackPath: null,
      lastPosition: 0
    },
    watchedFolders: [],
    library: [],      // [{ path, fileName, folder, size, title, artist, album, genre, format, duration, bitrate, favorite }]
    playlists: [],    // [{ id, name, trackPaths: [] }]
    history: []       // [path, ...] most recent first (max 50)
  };

  function mergeDefaults(raw) {
    if (!raw || typeof raw !== 'object') {
      return structuredClone(DEFAULT_DATA);
    }
    return {
      settings: { ...DEFAULT_DATA.settings, ...(raw.settings || {}) },
      watchedFolders: Array.isArray(raw.watchedFolders) ? raw.watchedFolders : [],
      library: Array.isArray(raw.library) ? raw.library : [],
      playlists: Array.isArray(raw.playlists) ? raw.playlists : [],
      history: Array.isArray(raw.history) ? raw.history : []
    };
  }

  async function loadAsync() {
    if (global.ravenfall && global.ravenfall.loadStore) {
      const disk = await global.ravenfall.loadStore();
      return mergeDefaults(disk);
    }
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      return mergeDefaults(raw ? JSON.parse(raw) : null);
    } catch {
      return mergeDefaults(null);
    }
  }

  function save(data) {
    const clean = {
      settings: data.settings,
      watchedFolders: data.watchedFolders,
      library: data.library.map((t) => ({
        path: t.path,
        fileName: t.fileName,
        folder: t.folder,
        size: t.size || 0,
        title: t.title,
        artist: t.artist,
        album: t.album || '',
        genre: t.genre || '',
        format: t.format || 'AUDIO',
        duration: t.duration || 0,
        bitrate: t.bitrate || 0,
        favorite: Boolean(t.favorite)
      })),
      playlists: data.playlists,
      history: (data.history || []).slice(0, 50)
    };

    if (global.ravenfall && global.ravenfall.saveStore) {
      global.ravenfall.saveStore(clean);
      return;
    }
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(clean));
    } catch {}
  }

  global.PulseStore = { loadAsync, save, DEFAULT_DATA };
})(window);
