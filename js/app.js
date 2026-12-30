/* ============================================================================
 * app.js — Main UI controller for Ravenfall Music Player (Electron + Steam UI)
 * ============================================================================ */
(function () {
  'use strict';

  const isElectron = Boolean(window.ravenfall && window.ravenfall.isElectron);
  const SUPPORTED_EXTS = new Set(['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'aac']);
  const engine = new PulseAudioEngine();

  const state = {
    view: 'now-playing',       // 'now-playing' | 'library' | 'playlists'
    sidebarFilter: 'current',  // 'current' | 'favorites'
    sidebarOpen: true,
    queueOpen: false,
    searchQuery: '',
    watchedFolders: [],
    library: [],               // persistent disk-backed tracks (or session tracks in browser)
    sessionTrackPaths: [],     // in-memory only; starts empty on every app launch
    queue: [],                 // active Up Next queue (references library track objects)
    currentTrack: null,        // currently loaded track object
    playlists: [],             // [{ id, name, trackPaths: [] }]
    history: [],               // [path, ...]
    activePlaylistId: null,
    shuffle: false,
    repeat: 'off',             // 'off' | 'all' | 'one'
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
    isScrubbing: false,
    sleepTimerId: null,
    sleepIntervalId: null,
    sleepEndTime: null,
    sleepEndOfTrack: false,
    accentHex: '#1a9fff',
    dragCounter: 0,
    activeDropAction: 'play',
    dragTrackInfo: null,
    modalCallback: null,
    coverCache: new Map()      // path -> objectUrl (hydrated lazily in memory)
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    fileInput: $('fileInput'),
    folderInput: $('folderInput'),
    sidebar: $('sidebar'),
    sidebarResizer: $('sidebarResizer'),
    brandToggleSidebar: $('brandToggleSidebar'),
    sidebarLabel: $('sidebarLabel'),
    sidebarCount: $('sidebarCount'),
    libraryList: $('libraryList'),
    sidebarEmpty: $('sidebarEmpty'),
    sidebarEmptyTitle: $('sidebarEmptyTitle'),
    sidebarEmptySub: $('sidebarEmptySub'),

    searchInput: $('searchInput'),
    searchClearBtn: $('searchClearBtn'),
    addFilesBtn: $('addFilesBtn'),
    openFolderBtn: $('openFolderBtn'),
    miniPlayerBtn: $('miniPlayerBtn'),
    settingsToggleBtn: $('settingsToggleBtn'),
    settingsPopover: $('settingsPopover'),

    winControls: $('winControls'),
    winMinBtn: $('winMinBtn'),
    winMaxBtn: $('winMaxBtn'),
    winCloseBtn: $('winCloseBtn'),
    iconWinMax: $('iconWinMax'),
    iconWinRestore: $('iconWinRestore'),

    viewNowPlaying: $('viewNowPlaying'),
    viewLibrary: $('viewLibrary'),
    viewPlaylists: $('viewPlaylists'),

    emptyState: $('emptyState'),
    emptyBrowseFolder: $('emptyBrowseFolder'),
    emptyBrowseFiles: $('emptyBrowseFiles'),
    nowPlaying: $('nowPlaying'),
    heroBackdrop: $('heroBackdrop'),
    heroFormatBadge: $('heroFormatBadge'),
    heroBitrateBadge: $('heroBitrateBadge'),
    heroGenreBadge: $('heroGenreBadge'),
    heroAlbumSep: $('heroAlbumSep'),
    trackTitle: $('trackTitle'),
    trackArtist: $('trackArtist'),
    trackAlbum: $('trackAlbum'),
    heroPlayBtn: $('heroPlayBtn'),
    heroPlayLabel: $('heroPlayLabel'),
    heroQueueBtn: $('heroQueueBtn'),
    heroFavBtn: $('heroFavBtn'),
    heroPlaylistBtn: $('heroPlaylistBtn'),

    visualContainer: $('visualContainer'),
    artFrame: $('artFrame'),
    albumArtImg: $('albumArtImg'),
    artFallback: $('artFallback'),

    librarySummary: $('librarySummary'),
    libRescanBtn: $('libRescanBtn'),
    libAddFolderBtn: $('libAddFolderBtn'),
    watchedFoldersBar: $('watchedFoldersBar'),
    albumGrid: $('albumGrid'),
    libraryGridEmpty: $('libraryGridEmpty'),

    playlistIndex: $('playlistIndex'),
    playlistGrid: $('playlistGrid'),
    playlistsEmpty: $('playlistsEmpty'),
    createPlaylistBtn: $('createPlaylistBtn'),
    playlistDetail: $('playlistDetail'),
    backToPlaylistsBtn: $('backToPlaylistsBtn'),
    playlistDetailTitle: $('playlistDetailTitle'),
    playlistDetailCount: $('playlistDetailCount'),
    playPlaylistBtn: $('playPlaylistBtn'),
    addCurrentToPlaylistBtn: $('addCurrentToPlaylistBtn'),
    renamePlaylistBtn: $('renamePlaylistBtn'),
    deletePlaylistBtn: $('deletePlaylistBtn'),
    playlistTrackList: $('playlistTrackList'),
    playlistDetailEmpty: $('playlistDetailEmpty'),

    queueDrawer: $('queueDrawer'),
    queueToggleBtn: $('queueToggleBtn'),
    queueCountLabel: $('queueCountLabel'),
    clearQueueBtn: $('clearQueueBtn'),
    queueList: $('queueList'),
    queueEmpty: $('queueEmpty'),

    scrubContainer: $('scrubContainer'),
    scrubFill: $('scrubFill'),
    scrubThumb: $('scrubThumb'),
    scrubTooltip: $('scrubTooltip'),
    currentTime: $('currentTime'),
    totalDuration: $('totalDuration'),

    barArtImg: $('barArtImg'),
    barArtFallback: $('barArtFallback'),
    barTitle: $('barTitle'),
    barArtist: $('barArtist'),
    barFavBtn: $('barFavBtn'),

    shuffleBtn: $('shuffleBtn'),
    prevBtn: $('prevBtn'),
    playPauseBtn: $('playPauseBtn'),
    nextBtn: $('nextBtn'),
    repeatBtn: $('repeatBtn'),
    repeatOneBadge: $('repeatOneBadge'),
    muteBtn: $('muteBtn'),
    volumeSlider: $('volumeSlider'),
    volumePercent: $('volumePercent'),
    volIconHigh: $('volIconHigh'),
    volIconLow: $('volIconLow'),
    volIconMute: $('volIconMute'),

    eqPresets: $('eqPresets'),
    sleepGrid: $('sleepGrid'),
    sleepStatus: $('sleepStatus'),
    sleepRemaining: $('sleepRemaining'),
    cancelSleepBtn: $('cancelSleepBtn'),
    sleepIndicator: $('sleepIndicator'),
    sleepIndicatorText: $('sleepIndicatorText'),
    seekStepControl: $('seekStepControl'),
    addFolderFromSettings: $('addFolderFromSettings'),
    aboutVersion: $('aboutVersion'),
    ravenfallLink: $('ravenfallLink'),

    playlistMenu: $('playlistMenu'),
    modalBackdrop: $('modalBackdrop'),
    modalTitle: $('modalTitle'),
    modalInput: $('modalInput'),
    modalCancelBtn: $('modalCancelBtn'),
    modalConfirmBtn: $('modalConfirmBtn'),

    dropOverlay: $('dropOverlay'),
    dropSingleZone: $('dropSingleZone'),
    dropSplitZones: $('dropSplitZones'),
    toast: $('toast')
  };

  const SIDEBAR_MIN_W = 220;
  const SIDEBAR_MAX_W = 520;
  const SIDEBAR_DEFAULT_W = 310;

  /* ============================================================================
   * Utilities
   * ============================================================================ */
  function uid() {
    return 'pl_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const t = Math.floor(sec);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function isAudioName(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    return SUPPORTED_EXTS.has(ext);
  }

  function estimateBitrate(sizeBytes, durationSec, ext) {
    if (!sizeBytes || !durationSec || durationSec < 1) return 0;
    const kbps = Math.round((sizeBytes * 8) / durationSec / 1000);
    if (ext === 'flac' || ext === 'wav') return kbps > 0 ? kbps : 0;
    return kbps > 32 && kbps < 2000 ? kbps : 0;
  }

  function getTrackUrl(track) {
    if (!track) return null;
    if (track.blobUrl) return track.blobUrl;
    if (isElectron && track.path) return window.ravenfall.toAudioUrl(track.path);
    return null;
  }

  function getCoverUrl(track) {
    if (!track) return null;
    if (track.coverUrl) return track.coverUrl;
    if (track.path && state.coverCache.has(track.path)) return state.coverCache.get(track.path);
    return null;
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2400);
  }

  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      PulseStore.save({
        settings: state.settings,
        watchedFolders: state.watchedFolders,
        library: state.library,
        playlists: state.playlists,
        history: state.history
      });
    }, 220);
  }

  function syncRemoteState() {
    if (!isElectron) return;
    const t = state.currentTrack;
    window.ravenfall.sendPlayerState({
      title: t ? t.title : 'Nothing Playing',
      artist: t ? t.artist : 'Ravenfall Music Player',
      coverUrl: getCoverUrl(t),
      isPlaying: !engine.paused,
      currentTime: engine.currentTime,
      duration: engine.duration || (t ? t.duration : 0),
      accent: state.accentHex
    });
  }

  /* ============================================================================
   * Ambient Palette & Views
   * ============================================================================ */
  function applyPalette(palette) {
    const p = palette || PulseMetadata.DEFAULT_PALETTE;
    state.accentHex = p.accent;
    const r = document.documentElement.style;
    r.setProperty('--glow-1', p.glow1);
    r.setProperty('--glow-2', p.glow2);
    r.setProperty('--accent', p.accent);
    r.setProperty('--accent-rgb', p.accentRgb);
  }

  function setView(view) {
    state.view = view;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.view === view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    els.viewNowPlaying.hidden = view !== 'now-playing';
    els.viewLibrary.hidden = view !== 'library';
    els.viewPlaylists.hidden = view !== 'playlists';
    if (view === 'library') renderLibraryGrid();
    if (view === 'playlists') renderPlaylists();
  }

  function applySidebarWidth(width) {
    const clamped = Math.max(SIDEBAR_MIN_W, Math.min(SIDEBAR_MAX_W, Math.round(Number(width) || SIDEBAR_DEFAULT_W)));
    state.settings.sidebarWidth = clamped;
    document.documentElement.style.setProperty('--sidebar-w', `${clamped}px`);
  }

  function setSidebarOpen(open) {
    state.sidebarOpen = open;
    state.settings.sidebarOpen = open;
    els.sidebar.classList.toggle('collapsed', !open);
    scheduleSave();
  }

  function setQueueOpen(open) {
    state.queueOpen = open;
    els.queueDrawer.classList.toggle('collapsed', !open);
    els.queueToggleBtn.classList.toggle('active', open);
    els.queueToggleBtn.setAttribute('aria-expanded', String(open));
  }

  /* ============================================================================
   * Track Ingestion (Disk Paths in Electron + File Fallback in Browser)
   * ============================================================================ */
  function probeDuration(url) {
    return new Promise((resolve) => {
      const a = new Audio();
      a.crossOrigin = 'anonymous';
      a.preload = 'metadata';
      const done = (d) => { a.src = ''; resolve(Number.isFinite(d) ? d : 0); };
      a.addEventListener('loadedmetadata', () => done(a.duration), { once: true });
      a.addEventListener('error', () => done(0), { once: true });
      a.src = url;
    });
  }

  async function ingestPaths(paths, mode = 'auto', addFolder = null) {
    const cleanPaths = Array.from(new Set(paths)).filter((p) => p && isAudioName(p));
    if (!cleanPaths.length) {
      showToast('No supported audio files found');
      return;
    }

    if (addFolder && !state.watchedFolders.includes(addFolder)) {
      state.watchedFolders.push(addFolder);
    }

    const addedTracks = [];
    for (const filePath of cleanPaths) {
      let existing = state.library.find((t) => t.path === filePath);
      if (existing) {
        addedTracks.push(existing);
        continue;
      }
      const info = await window.ravenfall.getFileInfo(filePath);
      if (!info) continue;
      const ext = (info.name.split('.').pop() || '').toLowerCase();
      const track = {
        path: filePath,
        fileName: info.name,
        folder: info.folder,
        size: info.size || 0,
        title: info.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '),
        artist: 'Unknown Artist',
        album: '',
        genre: '',
        format: ext.toUpperCase() || 'AUDIO',
        duration: 0,
        bitrate: 0,
        favorite: false
      };
      state.library.push(track);
      addedTracks.push(track);
    }

    // Track every imported/loaded/added path in this session's Current list
    addSessionTracks(cleanPaths, false);

    if (!addedTracks.length) {
      renderSidebar();
      return;
    }

    const shouldPlay = mode === 'play' || (mode === 'auto' && !state.currentTrack);
    if (shouldPlay) {
      if (mode === 'play' || state.queue.length === 0) {
        state.queue = [...addedTracks];
      }
      playTrack(addedTracks[0]);
    } else if (mode === 'queue') {
      state.queue.push(...addedTracks);
      showToast(`Added ${addedTracks.length} track${addedTracks.length === 1 ? '' : 's'} to queue`);
    }

    renderAll();
    scheduleSave();

    // Hydrate tags, cover art & duration asynchronously
    for (const track of addedTracks) {
      await hydrateTrackMetadata(track);
    }
    scheduleSave();
    renderAll();
  }

  async function hydrateTrackMetadata(track) {
    if (!track) return;
    const ext = (track.fileName.split('.').pop() || '').toLowerCase();
    const url = getTrackUrl(track);
    if (isElectron && track.path) {
      const [meta, dur] = await Promise.all([
        PulseMetadata.parseAudioPath(track.path, track.fileName),
        track.duration ? Promise.resolve(track.duration) : (url ? probeDuration(url) : Promise.resolve(0))
      ]);
      track.title = meta.title || track.title;
      track.artist = meta.artist || track.artist;
      track.album = meta.album || track.album;
      track.genre = meta.genre || track.genre;
      track.format = meta.format || track.format;
      if (dur) track.duration = dur;
      if (meta.coverUrl) state.coverCache.set(track.path, meta.coverUrl);
      track.bitrate = estimateBitrate(track.size, track.duration, ext);
    }
    if (state.currentTrack && state.currentTrack.path === track.path) {
      updateNowPlayingUI(track);
    }
  }

  async function ingestBrowserFiles(files, mode = 'auto') {
    const audioFiles = Array.from(files).filter((f) => isAudioName(f.name));
    if (!audioFiles.length) { showToast('No supported audio files found'); return; }

    // If running in Electron, resolve real disk paths and persist them!
    if (isElectron) {
      const paths = audioFiles.map((f) => window.ravenfall.getPathForFile(f)).filter(Boolean);
      if (paths.length) {
        return ingestPaths(paths, mode);
      }
    }

    const added = audioFiles.map((f) => ({
      path: `${f.name}::${f.size}`,
      fileName: f.name,
      folder: 'Local Files',
      size: f.size,
      blobUrl: URL.createObjectURL(f),
      title: f.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '),
      artist: 'Unknown Artist',
      album: '',
      genre: '',
      format: (f.name.split('.').pop() || 'AUDIO').toUpperCase(),
      duration: 0,
      bitrate: 0,
      favorite: false,
      _file: f
    }));

    state.library.push(...added);
    addSessionTracks(added.map((t) => t.path), false);
    const shouldPlay = mode === 'play' || (mode === 'auto' && !state.currentTrack);
    if (shouldPlay) {
      state.queue = [...added];
      playTrack(added[0]);
    } else {
      state.queue.push(...added);
      showToast(`Added ${added.length} track${added.length === 1 ? '' : 's'} to queue`);
    }
    renderAll();

    for (const t of added) {
      const [meta, dur] = await Promise.all([
        PulseMetadata.parseAudioFile(t._file),
        probeDuration(t.blobUrl)
      ]);
      Object.assign(t, { title: meta.title, artist: meta.artist, album: meta.album, genre: meta.genre, format: meta.format, coverUrl: meta.coverUrl, duration: dur });
      t.bitrate = estimateBitrate(t.size, t.duration, t.format.toLowerCase());
      if (state.currentTrack === t) updateNowPlayingUI(t);
    }
    renderAll();
  }

  async function addFolderInteractive() {
    if (isElectron) {
      const folders = await window.ravenfall.openFolderDialog();
      if (!folders.length) return;
      const files = await window.ravenfall.scanFolders(folders);
      for (const f of folders) {
        if (!state.watchedFolders.includes(f)) state.watchedFolders.push(f);
      }
      await ingestPaths(files, state.currentTrack ? 'queue' : 'auto');
      showToast(`Scanned ${folders.length} folder${folders.length === 1 ? '' : 's'} (${files.length} tracks)`);
    } else {
      els.folderInput.click();
    }
  }

  async function addFilesInteractive() {
    if (isElectron) {
      const files = await window.ravenfall.openFilesDialog();
      if (files.length) await ingestPaths(files, state.currentTrack ? 'queue' : 'auto');
    } else {
      els.fileInput.click();
    }
  }

  async function rescanWatchedFolders() {
    if (!isElectron || !state.watchedFolders.length) {
      showToast('No watched folders yet');
      return;
    }
    const files = await window.ravenfall.scanFolders(state.watchedFolders);
    await ingestPaths(files, 'none');
    showToast(`Rescanned library — ${state.library.length} tracks`);
  }

  /* ============================================================================
   * Playback Control
   * ============================================================================ */
  const PLAY_TRIANGLE_SVG = '<polygon points="6,4 20,12 6,20" fill="currentColor"></polygon>';
  const STOP_SQUARE_SVG = '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"></rect>';

  function updatePlayButtonIcons(isPlaying) {
    const playing = Boolean(isPlaying);
    document.body.classList.toggle('is-playing', playing);

    const mainIcon = $('mainPlayIcon');
    if (mainIcon) {
      mainIcon.innerHTML = playing ? PLAY_TRIANGLE_SVG : STOP_SQUARE_SVG;
    }
    els.playPauseBtn.title = playing ? 'Playing — click to stop/pause (Space)' : 'Stopped — click to play (Space)';
    els.playPauseBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');

    const heroIcon = $('heroPlayIcon');
    if (heroIcon) {
      heroIcon.innerHTML = playing ? PLAY_TRIANGLE_SVG : STOP_SQUARE_SVG;
    }
    els.heroPlayLabel.textContent = playing ? 'PLAYING' : 'PLAY';
    els.heroPlayBtn.title = playing ? 'Playing — click to stop/pause (Space)' : 'Stopped — click to play (Space)';
    els.heroPlayBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');

    syncRemoteState();
  }

  async function updateNowPlayingUI(track) {
    if (!track) {
      els.emptyState.hidden = false;
      els.nowPlaying.hidden = true;
      els.barTitle.textContent = 'Nothing Playing';
      els.barArtist.textContent = 'Ravenfall Music Player';
      els.barArtImg.hidden = true;
      els.barArtFallback.hidden = false;
      applyPalette(PulseMetadata.DEFAULT_PALETTE);
      return;
    }

    els.emptyState.hidden = true;
    els.nowPlaying.hidden = false;

    els.trackTitle.textContent = track.title || 'Unknown Title';
    els.trackArtist.textContent = track.artist || 'Unknown Artist';
    els.barTitle.textContent = track.title || 'Unknown Title';
    els.barArtist.textContent = track.artist || 'Unknown Artist';

    els.heroFormatBadge.textContent = (track.format || 'AUDIO').toUpperCase();
    if (track.bitrate > 0) {
      els.heroBitrateBadge.textContent = `${track.bitrate} KBPS`;
      els.heroBitrateBadge.hidden = false;
    } else {
      els.heroBitrateBadge.hidden = true;
    }
    if (track.genre) {
      els.heroGenreBadge.textContent = track.genre.toUpperCase();
      els.heroGenreBadge.hidden = false;
    } else {
      els.heroGenreBadge.hidden = true;
    }
    if (track.album) {
      els.trackAlbum.textContent = track.album;
      els.trackAlbum.hidden = false;
      els.heroAlbumSep.hidden = false;
    } else {
      els.trackAlbum.hidden = true;
      els.heroAlbumSep.hidden = true;
    }

    const fav = Boolean(track.favorite);
    els.heroFavBtn.classList.toggle('is-fav', fav);
    els.barFavBtn.classList.toggle('is-fav', fav);

    const cover = getCoverUrl(track);
    if (cover) {
      els.albumArtImg.src = cover;
      els.albumArtImg.hidden = false;
      els.artFallback.hidden = true;
      els.barArtImg.src = cover;
      els.barArtImg.hidden = false;
      els.barArtFallback.hidden = true;
      els.heroBackdrop.style.backgroundImage = `url("${cover}")`;

      const palette = await PulseMetadata.extractPaletteFromImage(cover);
      if (state.currentTrack && state.currentTrack.path === track.path) applyPalette(palette);
    } else {
      els.albumArtImg.hidden = true;
      els.artFallback.hidden = false;
      els.barArtImg.hidden = true;
      els.barArtFallback.hidden = false;
      els.heroBackdrop.style.backgroundImage = 'none';
      applyPalette(PulseMetadata.DEFAULT_PALETTE);
    }

    document.title = `${track.title} — Ravenfall Music Player`;
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title || '',
          artist: track.artist || '',
          album: track.album || '',
          artwork: cover ? [{ src: cover, sizes: '512x512', type: 'image/png' }] : []
        });
      } catch {}
    }
    syncRemoteState();
  }

  function playTrack(track, seekSeconds = 0, autoPlay = true) {
    if (!track) return;
    const url = getTrackUrl(track);
    if (!url) {
      showToast('File unavailable on disk');
      return;
    }

    state.currentTrack = track;
    state.settings.lastTrackPath = track.path;
    state.history = [track.path, ...state.history.filter((p) => p !== track.path)].slice(0, 50);
    addSessionTracks([track.path], true);

    // Ensure track is in queue
    if (!state.queue.some((q) => q.path === track.path)) {
      if (state.queue.length === 0) state.queue = [...state.library];
      else state.queue.unshift(track);
    }

    engine.load(url);
    if (seekSeconds > 0) {
      engine.audio.addEventListener('loadedmetadata', () => engine.seek(seekSeconds), { once: true });
    }
    if (autoPlay) {
      engine.play().catch(() => updatePlayButtonIcons(false));
    } else {
      updatePlayButtonIcons(false);
    }

    updateNowPlayingUI(track);
    renderSidebar();
    renderQueue();
    scheduleSave();

    // Ensure cover art is loaded lazily for disk tracks
    if (isElectron && !getCoverUrl(track)) {
      hydrateTrackMetadata(track).then(() => renderSidebar());
    }
  }

  function togglePlayPause() {
    if (!state.currentTrack) {
      if (state.library.length) playTrack(state.library[0]);
      else addFilesInteractive();
      return;
    }
    if (engine.paused) engine.play().catch(() => updatePlayButtonIcons(false));
    else engine.pause();
  }

  function nextTrack(auto = false) {
    const list = state.queue.length ? state.queue : state.library;
    if (!list.length) return;

    if (auto && state.repeat === 'one' && state.currentTrack) {
      engine.seek(0);
      engine.play().catch(() => {});
      return;
    }

    const curIdx = state.currentTrack ? list.findIndex((t) => t.path === state.currentTrack.path) : -1;
    if (state.shuffle && list.length > 1) {
      let idx = curIdx;
      while (idx === curIdx) idx = Math.floor(Math.random() * list.length);
      playTrack(list[idx]);
      return;
    }
    if (curIdx + 1 < list.length) playTrack(list[curIdx + 1]);
    else if (state.repeat === 'all' || !auto) playTrack(list[0]);
    else { engine.pause(); engine.seek(0); }
  }

  function prevTrack() {
    const list = state.queue.length ? state.queue : state.library;
    if (!list.length) return;
    if (engine.currentTime > 3) { engine.seek(0); return; }
    const curIdx = state.currentTrack ? list.findIndex((t) => t.path === state.currentTrack.path) : 0;
    const prevIdx = curIdx - 1 >= 0 ? curIdx - 1 : list.length - 1;
    playTrack(list[prevIdx]);
  }

  function toggleFavorite(track) {
    if (!track) return;
    track.favorite = !track.favorite;
    if (state.currentTrack && state.currentTrack.path === track.path) {
      els.heroFavBtn.classList.toggle('is-fav', track.favorite);
      els.barFavBtn.classList.toggle('is-fav', track.favorite);
    }
    showToast(track.favorite ? 'Added to Favorites' : 'Removed from Favorites');
    renderSidebar();
    scheduleSave();
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    els.shuffleBtn.classList.toggle('active', state.shuffle);
    showToast(state.shuffle ? 'Shuffle on' : 'Shuffle off');
  }

  function cycleRepeat() {
    const order = ['off', 'all', 'one'];
    state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
    els.repeatBtn.dataset.mode = state.repeat;
    els.repeatBtn.classList.toggle('active', state.repeat !== 'off');
    els.repeatOneBadge.hidden = state.repeat !== 'one';
    const labels = { off: 'Repeat: Off', all: 'Repeat: All', one: 'Repeat: One' };
    showToast(labels[state.repeat]);
  }

  function addSessionTracks(paths, moveToTop = false) {
    if (!Array.isArray(paths) || !paths.length) return;
    if (moveToTop) {
      for (let i = paths.length - 1; i >= 0; i--) {
        const p = paths[i];
        if (!p) continue;
        state.sessionTrackPaths = [p, ...state.sessionTrackPaths.filter((x) => x !== p)];
      }
    } else {
      const existing = new Set(state.sessionTrackPaths);
      for (const p of paths) {
        if (!p || existing.has(p)) continue;
        existing.add(p);
        state.sessionTrackPaths.push(p);
      }
    }
  }

  function updateVolumeUI() {
    const vol = engine.muted ? 0 : engine.volume;
    const pct = Math.round(vol * 100);
    els.volumeSlider.value = String(engine.volume);
    if (els.volumePercent) {
      els.volumePercent.textContent = `${pct}%`;
      els.volumePercent.classList.toggle('is-muted', engine.muted || pct === 0);
    }
    els.volIconHigh.hidden = vol === 0 || vol < 0.5;
    els.volIconLow.hidden = vol === 0 || vol >= 0.5;
    els.volIconMute.hidden = vol > 0;
  }

  function setVolume(val) {
    const clamped = Math.max(0, Math.min(1, Number(val)));
    engine.setVolume(clamped);
    if (clamped > 0 && engine.muted) engine.setMuted(false);
    state.settings.volume = clamped;
    updateVolumeUI();
    scheduleSave();
  }

  function toggleMute() {
    engine.setMuted(!engine.muted);
    updateVolumeUI();
    showToast(engine.muted ? 'Muted' : 'Unmuted');
  }

  /* ============================================================================
   * Rendering: Sidebar, Queue Drawer, Library Grid, Playlists
   * ============================================================================ */
  function matchesSearch(track) {
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;
    return [track.title, track.artist, track.album, track.genre, track.fileName]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  }

  function makeTrackRow(track, idx, listType) {
    const li = document.createElement('li');
    li.className = 'track-item';
    li.draggable = listType === 'queue' || listType === 'playlist';
    if (state.currentTrack && state.currentTrack.path === track.path) {
      li.classList.add('active');
    }

    const cover = getCoverUrl(track);
    const thumb = cover
      ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy" />`
      : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`;

    const removeBtn = listType !== 'library'
      ? `<button class="mini-btn danger" data-act="remove" title="Remove">&times;</button>`
      : '';

    li.innerHTML = `
      <div class="track-thumb">${thumb}</div>
      <div class="track-info">
        <div class="track-row-title">${escapeHtml(track.title)}</div>
        <div class="track-row-artist">${escapeHtml(track.artist || 'Unknown Artist')}</div>
      </div>
      <div class="track-row-right">
        <span class="track-row-duration">${track.duration ? formatTime(track.duration) : '--:--'}</span>
        <div class="track-row-actions">
          <button class="mini-btn" data-act="playlist" title="Add to playlist">+</button>
          ${removeBtn}
        </div>
      </div>
    `;

    li.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) {
        e.stopPropagation();
        if (btn.dataset.act === 'playlist') openPlaylistMenu(btn, track);
        else if (btn.dataset.act === 'remove') {
          if (listType === 'queue') {
            state.queue.splice(idx, 1);
            renderQueue();
          } else if (listType === 'playlist') {
            const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
            if (pl) { pl.trackPaths.splice(idx, 1); scheduleSave(); renderPlaylists(); }
          }
        }
        return;
      }
      playTrack(track);
    });

    if (li.draggable) {
      li.addEventListener('dragstart', (e) => {
        state.dragTrackInfo = { list: listType, index: idx };
        li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      });
      li.addEventListener('dragend', () => {
        li.classList.remove('dragging');
        document.querySelectorAll('.track-item.drag-over-top, .track-item.drag-over-bottom')
          .forEach((el) => el.classList.remove('drag-over-top', 'drag-over-bottom'));
        state.dragTrackInfo = null;
      });
      li.addEventListener('dragover', (e) => {
        if (!state.dragTrackInfo || state.dragTrackInfo.list !== listType) return;
        e.preventDefault();
        const rect = li.getBoundingClientRect();
        const top = e.clientY < rect.top + rect.height / 2;
        li.classList.toggle('drag-over-top', top);
        li.classList.toggle('drag-over-bottom', !top);
      });
      li.addEventListener('dragleave', () => li.classList.remove('drag-over-top', 'drag-over-bottom'));
      li.addEventListener('drop', (e) => {
        if (!state.dragTrackInfo || state.dragTrackInfo.list !== listType) return;
        e.preventDefault();
        e.stopPropagation();
        const from = state.dragTrackInfo.index;
        const rect = li.getBoundingClientRect();
        let to = idx + (e.clientY < rect.top + rect.height / 2 ? 0 : 1);
        if (from < to) to -= 1;
        if (from === to) return;

        if (listType === 'queue') {
          const [m] = state.queue.splice(from, 1);
          state.queue.splice(to, 0, m);
          renderQueue();
        } else if (listType === 'playlist') {
          const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
          if (pl) {
            const [m] = pl.trackPaths.splice(from, 1);
            pl.trackPaths.splice(to, 0, m);
            scheduleSave();
            renderPlaylists();
          }
        }
      });
    }

    return li;
  }

  function renderSidebar() {
    let source = [];
    if (state.sidebarFilter === 'favorites') {
      source = state.library.filter((t) => t.favorite);
    } else {
      source = state.sessionTrackPaths
        .map((p) => state.library.find((t) => t.path === p))
        .filter(Boolean);
    }

    const filtered = source.filter(matchesSearch);
    const labelMap = { current: 'CURRENT SESSION', favorites: 'FAVORITES' };
    els.sidebarLabel.textContent = labelMap[state.sidebarFilter] || 'CURRENT SESSION';
    els.sidebarCount.textContent = String(filtered.length);
    els.libraryList.innerHTML = '';
    if (els.sidebarEmptyTitle && els.sidebarEmptySub) {
      if (state.sidebarFilter === 'favorites') {
        els.sidebarEmptyTitle.textContent = 'No favorites yet';
        els.sidebarEmptySub.textContent = 'Click the heart icon on any track to save it to Favorites.';
      } else {
        els.sidebarEmptyTitle.textContent = 'No tracks in this session yet';
        els.sidebarEmptySub.textContent = 'Play a track or add audio files or a folder to populate Current.';
      }
    }
    els.sidebarEmpty.hidden = filtered.length > 0;
    filtered.forEach((t, i) => els.libraryList.appendChild(makeTrackRow(t, i, 'library')));
  }

  function renderQueue() {
    els.queueList.innerHTML = '';
    const filtered = state.queue.filter(matchesSearch);
    els.queueCountLabel.textContent = `${filtered.length} track${filtered.length === 1 ? '' : 's'}`;
    els.queueEmpty.hidden = filtered.length > 0;
    filtered.forEach((t) => {
      const realIdx = state.queue.indexOf(t);
      els.queueList.appendChild(makeTrackRow(t, realIdx, 'queue'));
    });
  }

  function renderLibraryGrid() {
    // Watched folder chips
    els.watchedFoldersBar.hidden = state.watchedFolders.length === 0;
    els.watchedFoldersBar.innerHTML = '';
    for (const folder of state.watchedFolders) {
      const chip = document.createElement('div');
      chip.className = 'folder-chip';
      const label = folder.split(/[\\/]/).pop() || folder;
      chip.innerHTML = `<span>${escapeHtml(label)}</span><button title="Remove folder">&times;</button>`;
      chip.querySelector('button').addEventListener('click', () => {
        state.watchedFolders = state.watchedFolders.filter((f) => f !== folder);
        scheduleSave();
        renderLibraryGrid();
      });
      els.watchedFoldersBar.appendChild(chip);
    }

    // Group tracks by album or folder name
    const groups = new Map();
    for (const t of state.library.filter(matchesSearch)) {
      const key = t.album || (t.folder ? t.folder.split(/[\\/]/).pop() : 'Singles') || 'Singles';
      if (!groups.has(key)) groups.set(key, { name: key, artist: t.artist, tracks: [], cover: null });
      const g = groups.get(key);
      g.tracks.push(t);
      if (!g.cover) g.cover = getCoverUrl(t);
    }

    const list = Array.from(groups.values());
    els.librarySummary.textContent = `${list.length} album${list.length === 1 ? '' : 's'} \u2022 ${state.library.length} track${state.library.length === 1 ? '' : 's'}`;
    els.albumGrid.innerHTML = '';
    els.libraryGridEmpty.hidden = list.length > 0;

    for (const group of list) {
      const card = document.createElement('div');
      card.className = 'album-card';
      const coverHtml = group.cover
        ? `<img src="${escapeHtml(group.cover)}" alt="" loading="lazy" />`
        : `<svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`;

      card.innerHTML = `
        <div class="album-cover">
          ${coverHtml}
          <div class="album-scrim"></div>
          <div class="card-play-overlay"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"></path></svg></div>
        </div>
        <div class="album-info">
          <div class="album-title">${escapeHtml(group.name)}</div>
          <div class="album-sub">${escapeHtml(group.artist || '')} &bull; ${group.tracks.length} track${group.tracks.length === 1 ? '' : 's'}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        state.queue = [...group.tracks];
        playTrack(group.tracks[0]);
        setView('now-playing');
      });
      els.albumGrid.appendChild(card);
    }
  }

  function renderPlaylists() {
    if (state.activePlaylistId) {
      const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
      if (!pl) { state.activePlaylistId = null; return renderPlaylists(); }
      els.playlistIndex.hidden = true;
      els.playlistDetail.hidden = false;
      els.playlistDetailTitle.textContent = pl.name.toUpperCase();
      els.playlistDetailCount.textContent = `${pl.trackPaths.length} track${pl.trackPaths.length === 1 ? '' : 's'}`;
      els.playlistTrackList.innerHTML = '';

      const tracks = pl.trackPaths.map((p) => state.library.find((t) => t.path === p)).filter(Boolean);
      els.playlistDetailEmpty.hidden = tracks.length > 0;
      tracks.forEach((t, i) => els.playlistTrackList.appendChild(makeTrackRow(t, i, 'playlist')));
      return;
    }

    els.playlistIndex.hidden = false;
    els.playlistDetail.hidden = true;
    els.playlistGrid.innerHTML = '';
    els.playlistsEmpty.hidden = state.playlists.length > 0;

    for (const pl of state.playlists) {
      const firstTrack = pl.trackPaths.map((p) => state.library.find((t) => t.path === p)).find((t) => t && getCoverUrl(t));
      const cover = firstTrack ? getCoverUrl(firstTrack) : null;
      const card = document.createElement('div');
      card.className = 'album-card';
      card.innerHTML = `
        <div class="album-cover">
          ${cover ? `<img src="${escapeHtml(cover)}" alt="" />` : `<svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`}
          <div class="album-scrim"></div>
          <div class="card-play-overlay"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"></path></svg></div>
        </div>
        <div class="album-info">
          <div class="album-title">${escapeHtml(pl.name)}</div>
          <div class="album-sub">${pl.trackPaths.length} track${pl.trackPaths.length === 1 ? '' : 's'}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        state.activePlaylistId = pl.id;
        renderPlaylists();
      });
      els.playlistGrid.appendChild(card);
    }
  }

  function renderAll() {
    renderSidebar();
    renderQueue();
    if (state.view === 'library') renderLibraryGrid();
    if (state.view === 'playlists') renderPlaylists();
  }

  /* ============================================================================
   * Playlist Menu & Modal
   * ============================================================================ */
  function openPlaylistMenu(anchor, track) {
    const m = els.playlistMenu;
    m.innerHTML = '';
    const lbl = document.createElement('div');
    lbl.className = 'menu-label';
    lbl.textContent = state.playlists.length ? 'Add to playlist' : 'No playlists yet';
    m.appendChild(lbl);

    for (const pl of state.playlists) {
      const b = document.createElement('button');
      b.textContent = pl.name;
      b.addEventListener('click', () => {
        pl.trackPaths.push(track.path);
        scheduleSave();
        if (state.view === 'playlists') renderPlaylists();
        showToast(`Added to "${pl.name}"`);
        m.hidden = true;
      });
      m.appendChild(b);
    }

    const createBtn = document.createElement('button');
    createBtn.textContent = '+ Create new playlist...';
    createBtn.addEventListener('click', () => {
      m.hidden = true;
      openModal('New Playlist', '', (name) => {
        state.playlists.push({ id: uid(), name, trackPaths: [track.path] });
        scheduleSave();
        if (state.view === 'playlists') renderPlaylists();
        showToast(`Created "${name}"`);
      });
    });
    m.appendChild(createBtn);

    const rect = anchor.getBoundingClientRect();
    m.style.top = `${Math.min(window.innerHeight - 190, rect.bottom + 6)}px`;
    m.style.left = `${Math.max(12, Math.min(window.innerWidth - 195, rect.left))}px`;
    m.hidden = false;
  }

  function openModal(title, initial, cb) {
    els.modalTitle.textContent = title;
    els.modalInput.value = initial || '';
    state.modalCallback = cb;
    els.modalBackdrop.hidden = false;
    setTimeout(() => { els.modalInput.focus(); els.modalInput.select(); }, 25);
  }

  function closeModal() {
    els.modalBackdrop.hidden = true;
    state.modalCallback = null;
  }

  /* ============================================================================
   * EQ & Sleep Timer
   * ============================================================================ */
  function syncEqUI() {
    const gains = state.settings.eqGains || [0, 0, 0, 0, 0];
    engine.applyEqGains(gains);
    gains.forEach((g, idx) => {
      const s = document.querySelector(`.eq-slider[data-band="${idx}"]`);
      const l = $(`eqVal${idx}`);
      if (s) s.value = String(g);
      if (l) l.textContent = g > 0 ? `+${g}` : `${g}`;
    });
    document.querySelectorAll('#eqPresets .preset-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.preset === state.settings.eqPreset);
    });
  }

  function clearSleepTimer() {
    clearTimeout(state.sleepTimerId);
    clearInterval(state.sleepIntervalId);
    state.sleepTimerId = null;
    state.sleepEndOfTrack = false;
    els.sleepStatus.hidden = true;
    els.sleepIndicator.hidden = true;
    document.querySelectorAll('#sleepGrid .sleep-option').forEach((b) => b.classList.toggle('active', b.dataset.minutes === '0'));
  }

  function setSleepTimer(min) {
    clearSleepTimer();
    document.querySelectorAll('#sleepGrid .sleep-option').forEach((b) => b.classList.toggle('active', Number(b.dataset.minutes) === min));
    if (min === 0) { showToast('Sleep timer off'); return; }
    if (min === -1) {
      state.sleepEndOfTrack = true;
      els.sleepStatus.hidden = false;
      els.sleepRemaining.textContent = 'End of track';
      els.sleepIndicator.hidden = false;
      els.sleepIndicatorText.textContent = 'Track end';
      showToast('Will pause after this track');
      return;
    }
    const ms = min * 60 * 1000;
    state.sleepEndTime = Date.now() + ms;
    els.sleepStatus.hidden = false;
    els.sleepIndicator.hidden = false;
    const tick = () => {
      const fmt = formatTime(Math.max(0, (state.sleepEndTime - Date.now()) / 1000));
      els.sleepRemaining.textContent = fmt;
      els.sleepIndicatorText.textContent = fmt;
    };
    tick();
    state.sleepIntervalId = setInterval(tick, 1000);
    state.sleepTimerId = setTimeout(() => {
      engine.fadeOutAndPause(4);
      clearSleepTimer();
      showToast('Sleep timer paused playback');
    }, ms);
    showToast(`Sleep timer set for ${min} min`);
  }

  /* ============================================================================
   * Scrub & Event Wiring
   * ============================================================================ */
  function seekFromPointer(clientX) {
    const rect = els.scrubContainer.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (engine.duration > 0) {
      engine.seek(ratio * engine.duration);
      els.scrubFill.style.width = `${ratio * 100}%`;
      els.scrubThumb.style.left = `${ratio * 100}%`;
      els.currentTime.textContent = formatTime(ratio * engine.duration);
    }
  }

  // Audio events — keep Play (triangle) / Stop (square) icon strictly synced with real state
  let lastSyncTs = 0;
  const syncPlaybackState = () => updatePlayButtonIcons(!engine.paused && !engine.audio.ended);
  engine.on('play', syncPlaybackState);
  engine.on('playing', syncPlaybackState);
  engine.on('pause', syncPlaybackState);
  engine.on('emptied', () => updatePlayButtonIcons(false));
  engine.on('abort', () => updatePlayButtonIcons(false));
  engine.on('error', () => updatePlayButtonIcons(false));
  engine.on('loadedmetadata', () => {
    els.totalDuration.textContent = formatTime(engine.duration);
    if (state.currentTrack && !state.currentTrack.duration && engine.duration) {
      state.currentTrack.duration = engine.duration;
      scheduleSave();
    }
  });
  engine.on('timeupdate', () => {
    if (state.isScrubbing) return;
    const cur = engine.currentTime;
    const dur = engine.duration;
    const pct = dur > 0 ? (cur / dur) * 100 : 0;
    els.scrubFill.style.width = `${pct}%`;
    els.scrubThumb.style.left = `${pct}%`;
    els.currentTime.textContent = formatTime(cur);
    if (dur > 0) els.totalDuration.textContent = formatTime(dur);
    state.settings.lastPosition = cur;

    const now = Date.now();
    if (now - lastSyncTs > 500) {
      lastSyncTs = now;
      syncRemoteState();
    }
  });
  engine.on('ended', () => {
    if (state.sleepEndOfTrack) {
      clearSleepTimer();
      engine.pause();
      updatePlayButtonIcons(false);
      showToast('Sleep timer paused playback');
      return;
    }
    updatePlayButtonIcons(false);
    nextTrack(true);
  });

  // Electron Window, Tray, Mini-Player & File Associations
  if (isElectron) {
    els.winMinBtn.addEventListener('click', () => window.ravenfall.minimize());
    els.winMaxBtn.addEventListener('click', () => window.ravenfall.maximizeToggle());
    els.winCloseBtn.addEventListener('click', () => window.ravenfall.close());
    window.ravenfall.onMaximized((max) => {
      els.iconWinMax.hidden = max;
      els.iconWinRestore.hidden = !max;
    });

    els.miniPlayerBtn.addEventListener('click', async () => {
      const open = await window.ravenfall.toggleMiniPlayer();
      els.miniPlayerBtn.classList.toggle('active', open);
    });
    window.ravenfall.onMiniClosed(() => els.miniPlayerBtn.classList.remove('active'));

    window.ravenfall.onTrayCommand(({ command, payload }) => {
      if (command === 'play-pause') togglePlayPause();
      else if (command === 'next') nextTrack(false);
      else if (command === 'prev') prevTrack();
      else if (command === 'seek' && Number.isFinite(payload)) engine.seek(payload);
    });

    window.ravenfall.onOpenFiles((files) => {
      if (files && files.length) {
        ingestPaths(files, 'play');
        setView('now-playing');
      }
    });
  } else {
    els.winControls.hidden = true;
    els.miniPlayerBtn.hidden = true;
  }

  // Navigation & controls
  document.querySelectorAll('.nav-tab').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));
  els.brandToggleSidebar.addEventListener('click', () => setSidebarOpen(!state.sidebarOpen));

  document.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.sidebarFilter = chip.dataset.filter;
      document.querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderSidebar();
    });
  });

  // Left Sidebar Resizer (drag to resize, double-click to reset)
  if (els.sidebarResizer) {
    let resizingSidebar = false;
    els.sidebarResizer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !state.sidebarOpen) return;
      resizingSidebar = true;
      els.sidebarResizer.classList.add('dragging');
      document.body.classList.add('is-resizing');
      els.sidebarResizer.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    els.sidebarResizer.addEventListener('pointermove', (e) => {
      if (!resizingSidebar) return;
      const rect = els.sidebar.getBoundingClientRect();
      applySidebarWidth(e.clientX - rect.left);
    });
    const endResize = (e) => {
      if (!resizingSidebar) return;
      resizingSidebar = false;
      els.sidebarResizer.classList.remove('dragging');
      document.body.classList.remove('is-resizing');
      try { els.sidebarResizer.releasePointerCapture(e.pointerId); } catch {}
      scheduleSave();
    };
    els.sidebarResizer.addEventListener('pointerup', endResize);
    els.sidebarResizer.addEventListener('pointercancel', endResize);
    els.sidebarResizer.addEventListener('dblclick', () => {
      applySidebarWidth(SIDEBAR_DEFAULT_W);
      scheduleSave();
      showToast('Sidebar width reset');
    });
  }

  els.addFilesBtn.addEventListener('click', addFilesInteractive);
  els.emptyBrowseFiles.addEventListener('click', addFilesInteractive);
  els.openFolderBtn.addEventListener('click', addFolderInteractive);
  els.emptyBrowseFolder.addEventListener('click', addFolderInteractive);
  els.libAddFolderBtn.addEventListener('click', addFolderInteractive);
  els.libRescanBtn.addEventListener('click', rescanWatchedFolders);
  els.addFolderFromSettings.addEventListener('click', () => { els.settingsPopover.hidden = true; addFolderInteractive(); });

  // Open external About link in default system browser
  if (els.ravenfallLink) {
    els.ravenfallLink.addEventListener('click', (e) => {
      e.preventDefault();
      const url = els.ravenfallLink.href;
      if (isElectron && window.ravenfall.openExternal) {
        window.ravenfall.openExternal(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    });
  }

  els.fileInput.addEventListener('change', (e) => { if (e.target.files.length) ingestBrowserFiles(e.target.files, 'auto'); e.target.value = ''; });
  els.folderInput.addEventListener('change', (e) => { if (e.target.files.length) ingestBrowserFiles(e.target.files, 'auto'); e.target.value = ''; });

  els.playPauseBtn.addEventListener('click', togglePlayPause);
  els.heroPlayBtn.addEventListener('click', togglePlayPause);
  els.prevBtn.addEventListener('click', prevTrack);
  els.nextBtn.addEventListener('click', () => nextTrack(false));
  els.shuffleBtn.addEventListener('click', toggleShuffle);
  els.repeatBtn.addEventListener('click', cycleRepeat);
  els.muteBtn.addEventListener('click', toggleMute);
  els.volumeSlider.addEventListener('input', (e) => setVolume(e.target.value));
  els.volumeSlider.addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    setVolume(Math.round((engine.volume + delta) * 100) / 100);
  }, { passive: false });
  els.queueToggleBtn.addEventListener('click', () => setQueueOpen(!state.queueOpen));
  els.clearQueueBtn.addEventListener('click', () => { state.queue = []; renderQueue(); showToast('Queue cleared'); });

  els.heroQueueBtn.addEventListener('click', () => {
    if (!state.currentTrack) return;
    if (!state.queue.some((q) => q.path === state.currentTrack.path)) state.queue.push(state.currentTrack);
    setQueueOpen(true);
    renderQueue();
    showToast('Added to Up Next');
  });
  els.heroFavBtn.addEventListener('click', () => toggleFavorite(state.currentTrack));
  els.barFavBtn.addEventListener('click', () => toggleFavorite(state.currentTrack));
  els.heroPlaylistBtn.addEventListener('click', (e) => {
    if (state.currentTrack) openPlaylistMenu(e.currentTarget, state.currentTrack);
  });

  // Search
  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    els.searchClearBtn.hidden = !state.searchQuery;
    renderAll();
  });
  els.searchClearBtn.addEventListener('click', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    els.searchClearBtn.hidden = true;
    renderAll();
    els.searchInput.focus();
  });

  // Playlists
  els.createPlaylistBtn.addEventListener('click', () => openModal('New Playlist', '', (name) => {
    state.playlists.push({ id: uid(), name, trackPaths: [] });
    scheduleSave();
    renderPlaylists();
  }));
  els.backToPlaylistsBtn.addEventListener('click', () => { state.activePlaylistId = null; renderPlaylists(); });
  els.renamePlaylistBtn.addEventListener('click', () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl) openModal('Rename Playlist', pl.name, (n) => { pl.name = n; scheduleSave(); renderPlaylists(); });
  });
  els.deletePlaylistBtn.addEventListener('click', () => {
    state.playlists = state.playlists.filter((p) => p.id !== state.activePlaylistId);
    state.activePlaylistId = null;
    scheduleSave();
    renderPlaylists();
    showToast('Playlist deleted');
  });
  els.playPlaylistBtn.addEventListener('click', () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (!pl) return;
    const tracks = pl.trackPaths.map((p) => state.library.find((t) => t.path === p)).filter(Boolean);
    if (!tracks.length) return;
    state.queue = tracks;
    playTrack(tracks[0]);
    setView('now-playing');
  });
  els.addCurrentToPlaylistBtn.addEventListener('click', () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl && state.currentTrack) {
      pl.trackPaths.push(state.currentTrack.path);
      scheduleSave();
      renderPlaylists();
      showToast(`Added to "${pl.name}"`);
    }
  });

  // Modal
  els.modalCancelBtn.addEventListener('click', closeModal);
  els.modalConfirmBtn.addEventListener('click', () => {
    const v = els.modalInput.value.trim();
    if (!v) return;
    const cb = state.modalCallback;
    closeModal();
    if (cb) cb(v);
  });
  els.modalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.modalConfirmBtn.click();
    if (e.key === 'Escape') closeModal();
  });
  els.modalBackdrop.addEventListener('click', (e) => { if (e.target === els.modalBackdrop) closeModal(); });

  // Settings Popover
  els.settingsToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const show = els.settingsPopover.hidden;
    els.settingsPopover.hidden = !show;
    els.settingsToggleBtn.classList.toggle('active', show);
  });
  els.sleepIndicator.addEventListener('click', (e) => {
    e.stopPropagation();
    els.settingsPopover.hidden = false;
    document.querySelector('.popover-tab[data-ptab="sleep"]').click();
  });
  document.querySelectorAll('.popover-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.popover-tab').forEach((t) => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.popover-panel').forEach((p) => { p.hidden = p.id !== `ptab-${tab.dataset.ptab}`; });
    });
  });

  els.eqPresets.addEventListener('click', (e) => {
    const chip = e.target.closest('.preset-chip');
    if (!chip) return;
    state.settings.eqPreset = chip.dataset.preset;
    state.settings.eqGains = [...(PulseEqPresets[chip.dataset.preset] || PulseEqPresets.flat)];
    syncEqUI();
    scheduleSave();
  });
  document.querySelectorAll('.eq-slider').forEach((s) => {
    s.addEventListener('input', (e) => {
      const i = Number(e.target.dataset.band);
      const v = Number(e.target.value);
      state.settings.eqGains[i] = v;
      state.settings.eqPreset = 'custom';
      engine.setBandGain(i, v);
      $(`eqVal${i}`).textContent = v > 0 ? `+${v}` : `${v}`;
      document.querySelectorAll('#eqPresets .preset-chip').forEach((c) => c.classList.remove('active'));
      scheduleSave();
    });
  });
  els.sleepGrid.addEventListener('click', (e) => {
    const b = e.target.closest('.sleep-option');
    if (b) setSleepTimer(Number(b.dataset.minutes));
  });
  els.cancelSleepBtn.addEventListener('click', () => setSleepTimer(0));
  els.seekStepControl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-step]');
    if (!b) return;
    state.settings.seekStep = Number(b.dataset.step);
    els.seekStepControl.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    scheduleSave();
  });

  document.addEventListener('click', (e) => {
    if (!els.settingsPopover.hidden && !els.settingsPopover.contains(e.target) && !els.settingsToggleBtn.contains(e.target)) {
      els.settingsPopover.hidden = true;
      els.settingsToggleBtn.classList.remove('active');
    }
    if (!els.playlistMenu.hidden && !els.playlistMenu.contains(e.target)) els.playlistMenu.hidden = true;
  });

  // Scrub Bar
  els.scrubContainer.addEventListener('pointerdown', (e) => {
    state.isScrubbing = true;
    els.scrubContainer.classList.add('dragging');
    els.scrubContainer.setPointerCapture(e.pointerId);
    seekFromPointer(e.clientX);
  });
  els.scrubContainer.addEventListener('pointermove', (e) => {
    const rect = els.scrubContainer.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (engine.duration > 0) {
      els.scrubTooltip.textContent = formatTime(ratio * engine.duration);
      els.scrubTooltip.style.left = `${ratio * 100}%`;
      els.scrubTooltip.hidden = false;
    }
    if (state.isScrubbing) seekFromPointer(e.clientX);
  });
  els.scrubContainer.addEventListener('pointerup', (e) => {
    if (state.isScrubbing) {
      state.isScrubbing = false;
      els.scrubContainer.classList.remove('dragging');
      try { els.scrubContainer.releasePointerCapture(e.pointerId); } catch {}
    }
  });
  els.scrubContainer.addEventListener('pointerleave', () => { if (!state.isScrubbing) els.scrubTooltip.hidden = true; });

  // Global Drag & Drop
  const hasExternalFiles = (e) => !state.dragTrackInfo && Array.from(e.dataTransfer?.types || []).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasExternalFiles(e)) return;
    e.preventDefault();
    state.dragCounter++;
    const hasExisting = Boolean(state.currentTrack);
    els.dropSingleZone.hidden = hasExisting;
    els.dropSplitZones.hidden = !hasExisting;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => {
    if (!hasExternalFiles(e)) return;
    e.preventDefault();
    const zone = e.target.closest('.drop-zone');
    document.querySelectorAll('.drop-zone').forEach((z) => z.classList.toggle('hover', z === zone));
    state.activeDropAction = zone ? zone.dataset.action : (state.currentTrack ? 'queue' : 'play');
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasExternalFiles(e)) return;
    state.dragCounter = Math.max(0, state.dragCounter - 1);
    if (state.dragCounter === 0) els.dropOverlay.hidden = true;
  });
  window.addEventListener('drop', async (e) => {
    if (!hasExternalFiles(e)) return;
    e.preventDefault();
    state.dragCounter = 0;
    els.dropOverlay.hidden = true;
    const action = state.currentTrack ? state.activeDropAction : 'play';
    const files = e.dataTransfer.files;
    if (files && files.length) ingestBrowserFiles(files, action);
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || !els.modalBackdrop.hidden) return;
    const step = e.shiftKey ? 10 : (state.settings.seekStep || 5);
    switch (e.code) {
      case 'Space': e.preventDefault(); togglePlayPause(); break;
      case 'ArrowLeft': e.preventDefault(); engine.seek(engine.currentTime - step); break;
      case 'ArrowRight': e.preventDefault(); engine.seek(engine.currentTime + step); break;
      case 'ArrowUp': e.preventDefault(); setVolume(engine.volume + 0.05); break;
      case 'ArrowDown': e.preventDefault(); setVolume(engine.volume - 0.05); break;
      case 'KeyM': toggleMute(); break;
      case 'KeyS': toggleShuffle(); break;
      case 'KeyR': cycleRepeat(); break;
      case 'KeyQ': setQueueOpen(!state.queueOpen); break;
      case 'Escape': els.settingsPopover.hidden = true; els.playlistMenu.hidden = true; break;
    }
  });

  // Media Session API
  if ('mediaSession' in navigator) {
    const bind = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch {} };
    bind('play', () => engine.play().catch(() => {}));
    bind('pause', () => engine.pause());
    bind('previoustrack', prevTrack);
    bind('nexttrack', () => nextTrack(false));
    bind('seekbackward', (d) => engine.seek(engine.currentTime - (d.seekOffset || 10)));
    bind('seekforward', (d) => engine.seek(engine.currentTime + (d.seekOffset || 10)));
  }

  /* ============================================================================
   * Bootstrap & Restore Real Disk Persistence
   * ============================================================================ */
  async function init() {
    const saved = await PulseStore.loadAsync();
    state.settings = saved.settings;
    state.watchedFolders = saved.watchedFolders;
    state.library = saved.library;
    state.playlists = saved.playlists;
    state.history = saved.history;

    engine.setVolume(state.settings.volume ?? 0.85);
    updateVolumeUI();
    syncEqUI();
    applySidebarWidth(state.settings.sidebarWidth ?? SIDEBAR_DEFAULT_W);
    setSidebarOpen(state.settings.sidebarOpen !== false);
    els.seekStepControl.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.step) === Number(state.settings.seekStep));
    });

    state.queue = [...state.library];
    renderAll();
    updatePlayButtonIcons(false);

    // Pull app version dynamically from package.json in Electron
    if (isElectron && window.ravenfall.getVersion && els.aboutVersion) {
      window.ravenfall.getVersion()
        .then((ver) => { if (ver) els.aboutVersion.textContent = `v${ver}`; })
        .catch(() => {});
    }

    // Restore last-played track paused at its saved position
    if (isElectron && state.settings.lastTrackPath) {
      const last = state.library.find((t) => t.path === state.settings.lastTrackPath);
      if (last) {
        playTrack(last, state.settings.lastPosition || 0, false);
      }
    }
  }

  init();
})();
