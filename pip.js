(() => {
  if (globalThis.__plexFloat) return;
  let busy = false;
  function video() {
    const all = [...document.querySelectorAll('video')].filter(v => v.id !== 'plex-float-proxy' && v.readyState >= 1 && v.videoWidth);
    all.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight));
    return all[0] || null;
  }
  function supported() { return !!video(); }
  function explain(error) {
    if (error?.name === 'NotAllowedError') return 'Click the Float button over the video to open the player.';
    if (error?.name === 'InvalidStateError') return 'Start the video and try Float again once it has loaded.';
    if (error?.name === 'NotSupportedError' || error?.name === 'SecurityError')
      return 'Picture-in-Picture is unavailable for this video or is disabled in your browser.';
    return 'Could not open Picture-in-Picture. Refresh Plex and try again.';
  }
  async function toggle() {
    if (busy) return { ok: true, pending: true };
    busy = true;
    try {
      // Enhanced popout (Plexbord 1.2.1): only exists while Enhance is on; content.js provides the hook.
      const pop = globalThis.__plexFloatPop;
      if (pop && pop.popped()) { await pop.close(); return { ok: true, popped: false }; }
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return { ok: true, popped: false };
      }
      const element = video();
      if (!element) return { ok: false, error: 'Start playing something in Plex first, then click Float.' };
      if (pop && pop.wanted() && await pop.open(element)) return { ok: true, popped: true };
      if (!document.pictureInPictureEnabled || typeof element.requestPictureInPicture !== 'function')
        return { ok: false, error: 'Picture-in-Picture is unavailable or disabled in this browser.' };
      const disabled = element.disablePictureInPicture;
      try {
        if (disabled) element.disablePictureInPicture = false;
        await element.requestPictureInPicture();
      } finally {
        if (disabled) element.disablePictureInPicture = true;
      }
      return { ok: true, popped: true };
    } catch (error) {
      try { console.warn('[Plexbord] popout failed:', error && error.name, error && error.message); } catch {}
      return { ok: false, error: explain(error) };
    } finally {
      busy = false;
    }
  }
  globalThis.__plexFloat = { toggle, supported, video };
})();
