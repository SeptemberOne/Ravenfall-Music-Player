/* ============================================================================
 * mini.js — Controller for the Ravenfall always-on-top Mini-Player window
 * ============================================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let lastDuration = 0;

  function fmt(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const t = Math.floor(sec);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  const PLAY_TRIANGLE_SVG = '<polygon points="6,4 20,12 6,20" fill="currentColor"></polygon>';
  const STOP_SQUARE_SVG = '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"></rect>';

  function updatePlayButtonIcons(isPlaying) {
    const playing = Boolean(isPlaying);
    const miniIcon = $('miniPlayIcon');
    if (miniIcon) {
      miniIcon.innerHTML = playing ? PLAY_TRIANGLE_SVG : STOP_SQUARE_SVG;
    }
    $('playPauseBtn').title = playing ? 'Playing — click to stop/pause' : 'Stopped — click to play';
    $('playPauseBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  function applyState(state) {
    if (!state) return;
    $('miniTitle').textContent = state.title || 'Nothing Playing';
    $('miniArtist').textContent = state.artist || 'Ravenfall Music Player';

    if (state.coverUrl) {
      $('miniArtImg').src = state.coverUrl;
      $('miniArtImg').hidden = false;
      $('miniArtFallback').hidden = true;
    } else {
      $('miniArtImg').hidden = true;
      $('miniArtFallback').hidden = false;
    }

    updatePlayButtonIcons(Boolean(state.isPlaying));

    lastDuration = state.duration || 0;
    const cur = state.currentTime || 0;
    const pct = lastDuration > 0 ? Math.min(100, (cur / lastDuration) * 100) : 0;
    $('miniProgressFill').style.width = `${pct}%`;
    $('miniCur').textContent = fmt(cur);
    $('miniDur').textContent = fmt(lastDuration);

    if (state.accent) {
      document.documentElement.style.setProperty('--accent', state.accent);
    }
  }

  $('playPauseBtn').addEventListener('click', () => window.ravenfall.sendMiniCommand('play-pause'));
  $('prevBtn').addEventListener('click', () => window.ravenfall.sendMiniCommand('prev'));
  $('nextBtn').addEventListener('click', () => window.ravenfall.sendMiniCommand('next'));
  $('expandBtn').addEventListener('click', () => window.ravenfall.showMain());
  $('closeBtn').addEventListener('click', () => window.ravenfall.closeMiniPlayer());

  $('miniScrub').addEventListener('click', (e) => {
    if (!lastDuration) return;
    const rect = $('miniScrub').getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    window.ravenfall.sendMiniCommand('seek', ratio * lastDuration);
  });

  if (window.ravenfall) {
    window.ravenfall.onPlayerStateSync(applyState);
  }
})();
