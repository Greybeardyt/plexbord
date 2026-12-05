(() => {
  if (globalThis.__plexFloatUI) return;
  globalThis.__plexFloatUI = true;
  const controller = globalThis.__plexFloat;
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4h7v7M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TOOLS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
  const LABEL_RE = /^(more|volume|mute|shuffle|repeat|settings|playback settings|play queue|queue|stop|subtitles|audio)/i;
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  // Storage keys keep the old plexFloat names so saved settings survive the rename to Plexbord.
  const SPEED_KEY = 'plexFloatPlaybackRate';
  const ENH_KEY = 'plexFloatEnhance';           // { strength, vivid } only; Enhance itself always starts off
  // Everything this script puts on the page has an id starting with "plex-float-".
  // Mutations inside those are ours and are never reacted to.
  const OURS = '[id^="plex-float-"]';
  const RECONCILE_MIN_MS = 250;   // reconcile runs at most this often
  let button, speedBtn, toolsBtn, menu, panel, outsideClose, toastTimer, hideTimer, lastReveal = 0, lastMouse = -1e9;
  let speed = 1;                  // chosen playback speed. 1 = we never touch playbackRate.
  let stopped = false;            // set by the circuit breaker; leaves the plain 1.0.0 Float button only
  const prune = (arr, now, span) => { while (arr.length && now - arr[0] > span) arr.shift(); };

  function toast(text) {
    let el = document.getElementById('plex-float-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'plex-float-toast';
      el.setAttribute('role', 'status');
      document.body.append(el);
    }
    el.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 5500);
  }
  function state() {
    const popped = isPopped();
    try { chrome.runtime.sendMessage({ type: 'FLOAT_PIP_STATE', popped }).catch(() => {}); } catch {}
    reconcile();
  }
  async function onClick(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!button) return;
    closeMenu(); closePanel();
    button.disabled = true;
    try {
      const result = await controller.toggle();
      if (!result.ok) toast(result.error);
      state();
    } catch (e) { toast('Float failed: ' + (e && e.message || e)); }
    finally { if (button) button.disabled = false; }
  }
  function currentVideo() { return controller.video && controller.video(); }
  // The hidden helper <video> used by the captureStream popout is ours, never Plex's.
  const isProxy = v => !!(v && v.id === 'plex-float-proxy');
  function isMainVideo(v) {
    return !!(v && v.tagName === 'VIDEO' && (v === currentVideo() || document.pictureInPictureElement === v || v.clientWidth >= 320));
  }
  // Would reading this video's pixels/audio be blocked by the browser (cross-origin without CORS)?
  // MSE/blob streams and same-origin files are fine; a CORS-mode element only plays if CORS passed.
  function mediaTainted(v) {
    const src = v.currentSrc || v.src || '';
    if (!src) return true;
    if (/^(blob|data):/i.test(src)) return false;
    try { if (new URL(src, location.href).origin === location.origin) return false; } catch { return true; }
    return !v.crossOrigin;
  }

  // ---- playback speed (unchanged from 1.1.1) --------------------------------------------------
  // At speed 1 nothing here ever touches a video. Writes happen only on play / loadeddata / canplay
  // (after a short delay), when the page changes the rate away from ours, and when the user picks a
  // speed. Writes are rate-limited, and if the page keeps fighting we give up instead of ping-ponging.
  const fmt = n => `${parseFloat(Number(n).toFixed(2))}×`;
  const sets = [], overs = [];
  let rateDisabled = false;
  const pending = new WeakMap();
  function setRate(video, force) {
    if (!video || video.tagName !== 'VIDEO') return;
    if (!force && (speed === 1 || rateDisabled || stopped)) return;
    if (Math.abs(video.playbackRate - speed) < 0.001) return;
    const now = performance.now();
    if (force) { sets.length = 0; overs.length = 0; rateDisabled = false; }
    else {
      prune(sets, now, 1000);
      if (sets.length >= 3) {
        prune(overs, now, 10000); overs.push(now);
        if (overs.length >= 3) rateDisabled = true;
        return;
      }
    }
    sets.push(now);
    try {
      if (speed !== 1 && video.preservesPitch === false) video.preservesPitch = true;
      video.playbackRate = speed;
    } catch {}
  }
  function applyLater(video) {
    if (speed === 1 || rateDisabled || stopped || pending.has(video)) return;
    pending.set(video, setTimeout(() => { pending.delete(video); setRate(video, false); }, 120));
  }
  function choose(rate) {
    speed = rate;
    try { chrome.storage.local.set({ [SPEED_KEY]: rate }); } catch {}
    refreshSpeedUI();
    setRate(currentVideo(), true);
  }
  function refreshSpeedUI() {
    if (!speedBtn) return;
    const label = fmt(speed);
    if (speedBtn.textContent !== label) speedBtn.textContent = label;
    const title = `Playback speed: ${label}`;
    if (speedBtn.title !== title) { speedBtn.title = title; speedBtn.setAttribute('aria-label', title); }
    speedBtn.classList.toggle('plex-float-speed-on', speed !== 1);
  }
  function closeMenu() {
    if (menu) { menu.remove(); menu = null; }
    if (speedBtn) speedBtn.setAttribute('aria-expanded', 'false');
    syncOutside();
  }
  function openMenu() {
    closeMenu(); closePanel();
    if (!speedBtn) return;
    menu = document.createElement('div');
    menu.id = 'plex-float-speed-menu';
    menu.setAttribute('role', 'menu');
    for (const rate of SPEEDS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(rate === speed));
      if (rate === speed) item.className = 'plex-float-speed-current';
      item.textContent = fmt(rate);
      item.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); choose(rate); closeMenu(); });
      menu.append(item);
    }
    document.body.append(menu);
    placeBelow(menu, speedBtn);
    speedBtn.setAttribute('aria-expanded', 'true');
    syncOutside();
    reveal();
  }
  function placeBelow(el, anchorBtn) {
    const r = anchorBtn.getBoundingClientRect();
    el.style.right = Math.max(8, Math.round(innerWidth - r.right)) + 'px';
    el.style.top = Math.round(r.bottom + 6) + 'px';
  }
  // One outside-click listener, present only while the speed menu or tools panel is open.
  function syncOutside() {
    const want = !!(menu || panel);
    if (want && !outsideClose) {
      outsideClose = e => {
        const t = e.target;
        if (t && t.closest && t.closest('#plex-float-speed-menu, #plex-float-speed, #plex-float-tools-panel, #plex-float-tools')) return;
        closeMenu(); closePanel();
      };
      document.addEventListener('pointerdown', outsideClose, true);
    } else if (!want && outsideClose) {
      document.removeEventListener('pointerdown', outsideClose, true);
      outsideClose = null;
    }
  }
  function onSpeedClick(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (menu) closeMenu(); else openMenu();
  }
  function makeSmallButton(id, anchor, onclick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = id;
    el.setAttribute('aria-haspopup', 'menu');
    el.setAttribute('aria-expanded', 'false');
    el.addEventListener('click', onclick);
    el.addEventListener('mousedown', e => e.stopPropagation());
    if (anchor) el.className = anchor.className + ' plex-float-inline';
    else el.className = 'plex-float-fixed';
    return el;
  }
  // Keep `el` placed immediately before `next`; recreate if missing or in the wrong mode.
  function ensureBefore(el, next, anchor, make) {
    const wantInline = !!anchor;
    const isInline = el && el.classList.contains('plex-float-inline');
    if (!el || !el.isConnected || isInline !== wantInline) {
      if (el) el.remove();
      el = make(anchor);
      next.parentElement.insertBefore(el, next);
    } else if (next.previousElementSibling !== el && next.parentElement) {
      next.parentElement.insertBefore(el, next);
    }
    return el;
  }
  function ensureSpeed(anchor) {
    if (stopped || !button) return;
    speedBtn = ensureBefore(speedBtn, button, anchor, a => makeSmallButton('plex-float-speed', a, onSpeedClick));
    refreshSpeedUI();
    toolsBtn = ensureBefore(toolsBtn, speedBtn, anchor, a => {
      const el = makeSmallButton('plex-float-tools', a, onToolsClick);
      el.innerHTML = TOOLS_ICON;
      el.title = 'Plexbord tools';
      el.setAttribute('aria-label', 'Plexbord tools');
      return el;
    });
    refreshToolsUI();
    if (!anchor) placeFixed();
  }
  // Fixed (fallback) layout: the speed label width varies (1× vs 1.75×), so keep the tools button
  // and moon just left of it. Runs only from the throttled reconcile; writes only on change.
  function placeFixed() {
    const vw = document.documentElement.clientWidth || innerWidth;
    const r = speedBtn.getBoundingClientRect();
    if (!r.width) return;
    const want = Math.round(vw - r.left + 4) + 'px';
    if (toolsBtn.style.right !== want) toolsBtn.style.right = want;
  }

  // ---- tools panel: volume boost, Sleepy mode, Enhance, screenshot -----------------------------
  function onToolsClick(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (panel) closePanel(); else openPanel();
  }
  function closePanel() {
    if (panel) { panel.remove(); panel = null; }
    if (toolsBtn) toolsBtn.setAttribute('aria-expanded', 'false');
    syncOutside();
  }
  function row(cls) { const d = document.createElement('div'); d.className = 'plex-float-row ' + (cls || ''); return d; }
  function slider(min, max, step, value, oninput, onchange) {
    const s = document.createElement('input');
    s.type = 'range'; s.min = min; s.max = max; s.step = step; s.value = value;
    s.addEventListener('input', () => oninput(+s.value));
    if (onchange) s.addEventListener('change', () => onchange(+s.value));
    return s;
  }
  function check(label, value, onchange) {
    const l = document.createElement('label'); l.className = 'plex-float-check';
    const c = document.createElement('input'); c.type = 'checkbox'; c.checked = value;
    c.addEventListener('change', () => onchange(c.checked));
    l.append(c, document.createTextNode(' ' + label));
    return { label: l, box: c };
  }
  function openPanel() {
    closeMenu(); closePanel();
    if (!toolsBtn) return;
    panel = document.createElement('div');
    panel.id = 'plex-float-tools-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Plexbord tools');
    // Keep clicks inside the panel from reaching Plex (which may toggle play/pause on click).
    panel.addEventListener('click', e => e.stopPropagation());
    const title = document.createElement('div'); title.className = 'plex-float-title'; title.textContent = 'Plexbord';

    const boostRow = row();
    const boostLabel = document.createElement('span'); boostLabel.textContent = 'Volume boost';
    const boostVal = document.createElement('span'); boostVal.className = 'plex-float-val'; boostVal.textContent = Math.round(boost * 100) + '%';
    boostRow.append(boostLabel, boostVal);
    const boostSlider = slider(100, 300, 10, Math.round(boost * 100), v => {
      const applied = setBoost(v / 100);
      boostVal.textContent = Math.round(applied * 100) + '%';
      if (applied * 100 !== v) boostSlider.value = Math.round(applied * 100);
    });

    const sleepyCheck = check('Sleepy mode', !!(sleepy && !sleepy.tripped), on => setSleepy(on));
    const sleepyHint = document.createElement('div'); sleepyHint.className = 'plex-float-hint';
    sleepyHint.textContent = 'Lets one more episode autoplay, then stops.';

    const enhCheck = check('Enhance (sharpen)', !!enh, on => { const ok = setEnhance(on); if (!ok) enhCheck.box.checked = false; });
    const enhRow = row();
    const enhLabel = document.createElement('span'); enhLabel.textContent = 'Strength';
    const enhVal = document.createElement('span'); enhVal.className = 'plex-float-val'; enhVal.textContent = Math.round(enhSettings.strength * 100) + '%';
    enhRow.append(enhLabel, enhVal);
    const enhSlider = slider(0, 1, 0.05, enhSettings.strength, v => {
      enhSettings.strength = v; enhVal.textContent = Math.round(v * 100) + '%'; enhanceSettingsChanged();
    }, () => saveEnh());
    const vividCheck = check('Vivid colour', enhSettings.vivid, on => { enhSettings.vivid = on; enhanceSettingsChanged(); saveEnh(); });

    const plainCheck = check('Chrome-style popout', enhSettings.plain, on => { enhSettings.plain = on; saveEnh(); });
    const plainHint = document.createElement('div'); plainHint.className = 'plex-float-hint';
    plainHint.textContent = 'Sharpened picture in Chrome’s own popout: no extra title bar, play/pause only. Applies next time you pop out.';

    const shot = document.createElement('button');
    shot.type = 'button'; shot.className = 'plex-float-action'; shot.textContent = 'Save screenshot';
    shot.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); screenshot(); });

    panel.append(title, boostRow, boostSlider, sleepyCheck.label, sleepyHint, enhCheck.label, enhRow, enhSlider, vividCheck.label, plainCheck.label, plainHint, shot);
    document.body.append(panel);
    placeBelow(panel, toolsBtn);
    toolsBtn.setAttribute('aria-expanded', 'true');
    syncOutside();
    reveal();
  }
  function refreshToolsUI() {
    if (toolsBtn) toolsBtn.classList.toggle('plex-float-tools-on', boost > 1 || !!enh || !!(sleepy && !sleepy.tripped));
    // Small always-visible moon while Sleepy mode is armed.
    const wantMoon = !!(sleepy && !sleepy.tripped);
    let moon = document.getElementById('plex-float-moon');
    // The moon is a small badge on the tools button, so it always sits with our controls.
    if (wantMoon && toolsBtn && (!moon || moon.parentElement !== toolsBtn)) {
      if (moon) moon.remove();
      moon = document.createElement('span');
      moon.id = 'plex-float-moon';
      moon.textContent = '☾';
      toolsBtn.append(moon);
      toolsBtn.title = 'Plexbord tools (Sleepy mode is on)';
    } else if (!wantMoon && moon) { moon.remove(); if (toolsBtn) toolsBtn.title = 'Plexbord tools'; }
  }

  // ---- volume boost ---------------------------------------------------------------------------
  // Nothing is created until the user first raises the boost above 100%. The audio graph is per
  // element (createMediaElementSource is one-shot), and cross-origin streams are never hooked,
  // because hooking them would silence the audio.
  let boost = 1, actx = null;
  const audioGraphs = new WeakMap(), boostRefused = new WeakSet();
  function route(g) {
    const want = boost > 1 ? 'boost' : 'direct';
    if (g.routed === want) { if (want === 'boost') g.gain.gain.value = boost; return; }
    try { g.source.disconnect(); g.gain.disconnect(); g.comp.disconnect(); } catch {}
    if (want === 'boost') {
      g.gain.gain.value = boost;
      g.source.connect(g.gain); g.gain.connect(g.comp); g.comp.connect(actx.destination);
    } else g.source.connect(actx.destination);   // 100%: straight through, no compressor
    g.routed = want;
  }
  function graphFor(v) {
    let g = audioGraphs.get(v);
    if (g) return g;
    if (boostRefused.has(v) || mediaTainted(v)) { boostRefused.add(v); return null; }
    try {
      if (!actx) actx = new AudioContext();
      const source = actx.createMediaElementSource(v);
      const gain = actx.createGain();
      const comp = actx.createDynamicsCompressor();   // limiter so boosted peaks don't clip
      comp.threshold.value = -6; comp.knee.value = 6; comp.ratio.value = 20;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      g = { source, gain, comp, routed: null };
      audioGraphs.set(v, g);
      route(g);
      return g;
    } catch { boostRefused.add(v); return null; }
  }
  function setBoost(b) {
    b = Math.min(3, Math.max(1, b));
    const v = currentVideo();
    if (!v) { boost = b; refreshToolsUI(); return b; }
    if (b > 1 || audioGraphs.has(v)) {
      const g = b > 1 ? graphFor(v) : audioGraphs.get(v);
      if (!g) {
        boost = 1; refreshToolsUI();
        toast('Volume boost is not available for this video: Plex is streaming it from another server that blocks audio processing. Normal volume still works.');
        return 1;
      }
      boost = b;
      route(g);
      if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
    } else boost = b;
    refreshToolsUI();
    return boost;
  }
  // A new episode/element while boost is on: hook it once (refused streams just play normally).
  function boostFollow(v) {
    if (boost === 1 || !isMainVideo(v)) return;
    const g = audioGraphs.get(v) || graphFor(v);
    if (g) route(g);
    else if (!v.__plexFloatWarned) {
      v.__plexFloatWarned = true;
      toast('Volume boost is paused for this video (it streams from another server). It plays at normal volume.');
    }
  }
  // A hooked element switching to a cross-origin source would go silent; tell the user how to fix it.
  function boostCheckSourceChange(v) {
    if (!audioGraphs.has(v) || v.__plexFloatTaintWarned) return;
    if ((v.currentSrc || v.src) && mediaTainted(v)) {
      v.__plexFloatTaintWarned = true;
      toast('Plexbord: this video switched to another server and may be silent with volume boost. Refresh the page to fix the sound.');
    }
  }

  // ---- Sleepy mode ----------------------------------------------------------------------------
  // Armed: the current episode finishes, one autoplay is allowed, then the next end / up-next /
  // new episode pauses playback. It then switches itself off. Never persisted.
  let sleepy = null;   // { key, autoplays, tripped, pauses: [], guardTimer }
  const keyIds = new WeakMap(); let keySeq = 0;
  function keyOf(v) {
    if (!keyIds.has(v)) keyIds.set(v, ++keySeq);
    return keyIds.get(v) + '|' + (v.currentSrc || v.src || '');
  }
  function setSleepy(on) {
    if (on) {
      const v = currentVideo();
      if (sleepy && sleepy.guardTimer) clearTimeout(sleepy.guardTimer);
      sleepy = { key: v ? keyOf(v) : null, autoplays: 0, tripped: false, pauses: [], guardTimer: 0 };
      toast('Sleepy mode on: this episode and one more, then playback stops.');
    } else {
      if (sleepy && sleepy.guardTimer) clearTimeout(sleepy.guardTimer);
      sleepy = null;
    }
    refreshToolsUI();
  }
  function sleepyPause(v) {
    const now = performance.now();
    prune(sleepy.pauses, now, 20000);
    if (sleepy.pauses.length >= 5) return;     // bounded: never fight the page forever
    sleepy.pauses.push(now);
    try { if (!v.paused) v.pause(); } catch {}
  }
  function cancelUpNext() {
    // Best effort: Plex's up-next / post-play card. Only buttons inside such a container.
    const boxes = document.querySelectorAll('[class*="UpNext"], [class*="upNext"], [class*="PostPlay"], [class*="postPlay"], [class*="AutoPlay"], [class*="autoPlay"]');
    for (const box of boxes) {
      if (box.closest(OURS)) continue;
      for (const b of box.querySelectorAll('button, [role="button"]')) {
        const label = (b.getAttribute('aria-label') || b.title || b.textContent || '').trim();
        if (/^(cancel|stop|not now|close|dismiss)\b/i.test(label)) { try { b.click(); } catch {} return true; }
      }
    }
    return false;
  }
  function sleepyStop(v) {
    if (!sleepy || sleepy.tripped) return;
    sleepy.tripped = true;
    cancelUpNext();
    if (v) sleepyPause(v);
    const cur = currentVideo(); if (cur && cur !== v) sleepyPause(cur);
    toast('☾ Sleepy mode stopped playback. Good night!');
    refreshToolsUI();
    // Keep pausing anything that autoplays for 20 s, then switch off completely.
    sleepy.guardTimer = setTimeout(() => { sleepy = null; refreshToolsUI(); }, 20000);
  }
  function sleepyMedia(e) {
    if (!sleepy) return;
    const v = e.target;
    if (!isMainVideo(v)) return;
    if (sleepy.tripped) { if (e.type === 'play' || e.type === 'playing') sleepyPause(v); return; }
    if (e.type === 'ended') { if (sleepy.autoplays >= 1) sleepyStop(v); return; }
    if (e.type !== 'loadeddata' && e.type !== 'play' && e.type !== 'playing') return;
    if (!(v.currentSrc || v.src)) return;
    const k = keyOf(v);
    if (sleepy.key === null) { sleepy.key = k; return; }
    if (k === sleepy.key) return;
    sleepy.key = k;
    sleepy.autoplays++;
    if (sleepy.autoplays === 1) toast('☾ Sleepy mode: last episode. Playback stops when it ends.');
    else sleepyStop(v);
  }
  // Called from the throttled reconcile only: Plex's up-next card during the allowed episode.
  function sleepyWatchUpNext() {
    if (!sleepy || sleepy.tripped || sleepy.autoplays < 1) return;
    const box = document.querySelector('[class*="UpNext"], [class*="upNext"], [class*="PostPlay"], [class*="postPlay"]');
    if (box && !box.closest(OURS) && box.getClientRects().length) sleepyStop(currentVideo());
  }

  // ---- screenshot -----------------------------------------------------------------------------
  const pad = n => String(n).padStart(2, '0');
  function shotName(v) {
    let title = '', meta = '';
    for (const sel of ['[class*="PlayerControlsMetadata-title"]', '[class*="MetadataPosterTitle"]', '[class*="PlayerMetadata"]', '[data-testid*="metadataTitle"]']) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) { title = title || el.textContent.trim(); meta += ' ' + el.textContent; }
    }
    const docTitle = document.title.replace(/^[\s▶►]+/, '').replace(/\s*[-–|·]\s*Plex\s*$/i, '').trim();
    if (!title) title = docTitle;
    meta += ' ' + docTitle;
    let ep = '';
    const m = /S(\d{1,2})\s*[·•:\-–]?\s*E(\d{1,3})/i.exec(meta);
    if (m) ep = `S${pad(+m[1])}E${pad(+m[2])}`;
    const cut = title.search(/S\d{1,2}\s*[·•:\-–]?\s*E\d{1,3}/i);
    if (cut > 0) title = title.slice(0, cut);
    title = title.replace(/S\d{1,2}\s*[·•:\-–]?\s*E\d{1,3}/i, '').replace(/[\s·•|\-–]+$/, '').trim();
    const t = Math.floor(v.currentTime || 0);
    const time = `${pad(Math.floor(t / 3600))}-${pad(Math.floor(t / 60) % 60)}-${pad(t % 60)}`;
    const name = [title || 'Plex', ep, time].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').slice(0, 150);
    return name + '.png';
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.id = 'plex-float-dl'; a.style.display = 'none';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const canvasToBlob = c => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('empty')), 'image/png'));
  function contentRect(v) {
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return r;
    const fit = getComputedStyle(v).objectFit;
    if (fit === 'fill') return r;
    const s = fit === 'cover' ? Math.max(r.width / vw, r.height / vh) : Math.min(r.width / vw, r.height / vh);
    const w = vw * s, h = vh * s;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }
  let shotBusy = false;
  async function screenshot() {
    if (shotBusy) return;
    const v = currentVideo();
    if (!v || !v.videoWidth) { toast('Start a video first, then take a screenshot.'); return; }
    shotBusy = true;
    const name = shotName(v);
    try {
      if (!mediaTainted(v)) {
        try {
          const c = document.createElement('canvas');
          c.width = v.videoWidth; c.height = v.videoHeight;
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          download(await canvasToBlob(c), name);
          toast(`Saved ${name} (${c.width}×${c.height})`);
          return;
        } catch { /* tainted after all: fall back to a screen capture */ }
      }
      if (document.pictureInPictureElement === v) { toast('This stream blocks frame grabs. Return the video to the tab, then try the screenshot again.'); return; }
      // Fallback: capture the visible tab and crop to the video (screen resolution, not native).
      closePanel(); closeMenu();
      const ours = [button, speedBtn, toolsBtn, document.getElementById('plex-float-moon'), document.getElementById('plex-float-toast')].filter(Boolean);
      const vis = ours.map(el => el.style.visibility);
      ours.forEach(el => { el.style.visibility = 'hidden'; });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rect = contentRect(v), dpr = devicePixelRatio || 1;
      let res;
      try { res = await chrome.runtime.sendMessage({ type: 'FLOAT_CAPTURE' }); }
      finally { ours.forEach((el, i) => { el.style.visibility = vis[i]; }); }
      if (!res || !res.ok) {
        toast('This stream blocks frame grabs, and Chrome needs permission for a screen capture: click the Plexbord toolbar icon twice (pop out, then back), then try again.');
        return;
      }
      const img = new Image();
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = res.dataUrl; });
      const sx = Math.max(0, Math.round(rect.left * dpr)), sy = Math.max(0, Math.round(rect.top * dpr));
      const sw = Math.min(img.width - sx, Math.round(rect.width * dpr)), sh = Math.min(img.height - sy, Math.round(rect.height * dpr));
      const c = document.createElement('canvas'); c.width = sw; c.height = sh;
      c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const screenName = name.replace(/\.png$/, ' (screen).png');
      download(await canvasToBlob(c), screenName);
      toast(`Saved ${screenName} (${sw}×${sh}, screen capture)`);
    } catch (e) {
      toast('Screenshot failed: ' + (e && e.message || e));
    } finally { shotBusy = false; }
  }

  // ---- Enhance: contrast-adaptive sharpening on the GPU --------------------------------------
  // Off = no canvas, no loop, no style changes. On = a WebGL2 canvas drawn over the video, paced by
  // requestVideoFrameCallback, so it only works when a new frame arrives. Cross-origin video can't
  // be read by WebGL; then a lighter SVG sharpen filter is used. A breaker turns it off if too slow.
  const enhSettings = { strength: 0.5, vivid: false, plain: false };   // plain: use Chrome's own popout window (no Plexbord window)
  let enh = null;
  const enhAttaches = [];
  function saveEnh() { try { chrome.storage.local.set({ [ENH_KEY]: { strength: enhSettings.strength, vivid: enhSettings.vivid, plain: enhSettings.plain } }); } catch {} }
  const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float;
uniform sampler2D t; uniform vec2 px; uniform float sharp; uniform float vivid;
in vec2 uv; out vec4 o;
vec3 s(float x, float y){ return texture(t, uv + vec2(x, y) * px).rgb; }
void main(){
  vec3 a = s(-1.,-1.), b = s(0.,-1.), c = s(1.,-1.);
  vec3 d = s(-1., 0.), e = s(0., 0.), f = s(1., 0.);
  vec3 g = s(-1., 1.), h = s(0., 1.), i = s(1., 1.);
  vec3 mn = min(min(min(d, e), min(f, b)), h);
  vec3 mx = max(max(max(d, e), max(f, b)), h);
  mn += min(mn, min(min(a, c), min(g, i)));
  mx += max(mx, max(max(a, c), max(g, i)));
  vec3 amp = sqrt(clamp(min(mn, 2.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
  vec3 w = amp * (-1.0 / mix(8.0, 5.0, sharp));
  vec3 col = clamp((e + (b + d + f + h) * w) / (1.0 + 4.0 * w), 0.0, 1.0);
  if (vivid > 0.5) {
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = clamp((mix(vec3(l), col, 1.12) - 0.5) * 1.05 + 0.5, 0.0, 1.0);
  }
  o = vec4(col, 1.0);
}`;
  function setEnhance(on) {
    if (!on) {
      const wasPop = !!pop;
      if (wasPop) popTeardown();
      enhanceOff(); refreshToolsUI();
      if (wasPop) reopenNative('');      // Enhance off: go back to the plain native popout
      return true;
    }
    const v = currentVideo();
    if (!v) { toast('Start a video first, then turn on Enhance.'); return false; }
    const ok = enhanceAttach(v);
    refreshToolsUI();
    // Already popped out with the plain native window: swap to the enhanced popout.
    if (ok && enh && enh.mode === 'gl' && document.pictureInPictureElement && !pop) {
      (async () => {
        try { await document.exitPictureInPicture(); } catch {}
        try { const r = await controller.toggle(); if (!r.ok) toast('Enhance is on, but the popout could not switch: ' + r.error); }
        catch (e) { toast('Enhance is on, but the popout could not switch.'); }
        state();
      })();
    }
    return ok;
  }
  // After the enhanced popout goes away because Enhance went off or failed: reopen the plain popout.
  // Chrome only allows that shortly after a click, so if it refuses we say so.
  function reopenNative(msg) {
    controller.toggle().then(r => { if (!r.ok) toast((msg ? msg + ' ' : '') + 'The popout closed. Click Float for the normal popout.'); else if (msg) toast(msg); })
      .catch(() => toast((msg ? msg + ' ' : '') + 'The popout closed. Click Float for the normal popout.'))
      .finally(state);
  }
  function enhanceOff() {
    if (!enh) return;
    const e = enh; enh = null;
    try { if (e.cb && e.video.cancelVideoFrameCallback) e.video.cancelVideoFrameCallback(e.cb); } catch {}
    clearInterval(e.dropTimer);
    if (e.canvas) {
      try { const lose = e.gl && e.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch {}
      e.canvas.remove();
    }
    if (e.ph) placeholderShow(e, false);
    if (e.svg) e.svg.remove();
    if (e.video) {
      if (e.mode === 'gl' && e.video.style.opacity !== e.prevOpacity) e.video.style.opacity = e.prevOpacity;
      if (e.mode === 'css' && e.video.style.filter !== e.prevFilter) e.video.style.filter = e.prevFilter;
    }
    removeEventListener('resize', enhanceResize);
    document.removeEventListener('fullscreenchange', enhanceResize, true);
  }
  function enhanceDisable(msg) {
    const wasPop = !!pop;
    if (wasPop) popTeardown();
    enhanceOff(); refreshToolsUI(); if (panel) { closePanel(); }
    if (wasPop) reopenNative(msg || ''); else if (msg) toast(msg);
  }
  function enhanceAttach(v) {
    const now = performance.now();
    prune(enhAttaches, now, 10000);
    if (enhAttaches.length >= 5) { enhanceDisable('Enhance turned off: the player kept changing under it.'); return false; }
    enhAttaches.push(now);
    enhanceOff();
    if (!mediaTainted(v) && attachGL(v)) { if (pop) popRebind(v); return true; }
    const ok = attachCss(v);
    if (pop) { popTeardown(); toast('Enhance is on, but this stream can’t be sharpened in the popout (it comes from another server). The popout closed; Float uses the normal popout.'); }
    return ok;
  }
  // WebGL setup shared by the in-page overlay and the popout. Returns null when the browser won't
  // give us WebGL2 or the video can't be read (cross-origin without CORS).
  function glInit(canvas, v) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: true });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch { return null; }
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    // Cross-origin check: uploading a tainted frame throws a SecurityError.
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); }
    catch { try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {} return null; }
    const u = { px: gl.getUniformLocation(prog, 'px'), sharp: gl.getUniformLocation(prog, 'sharp'), vivid: gl.getUniformLocation(prog, 'vivid') };
    return { canvas, gl, u, texW: v.videoWidth, texH: v.videoHeight };
  }
  // One sharpened draw of the current frame of v into r.canvas. Throws if the frame can't be read.
  function glDraw(r, v, fit) {
    const gl = r.gl;
    if (v.videoWidth !== r.texW || v.videoHeight !== r.texH) {
      r.texW = v.videoWidth; r.texH = v.videoHeight;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, v);
    const cw = r.canvas.width, ch = r.canvas.height, vw = v.videoWidth, vh = v.videoHeight;
    let w = cw, h = ch;
    // 'soft' (popout window): letterbox, except when the window is within a few percent of the video's
    // shape, where it fills the window and trims a sliver, so no thin black strip is ever visible.
    if (fit === 'soft') { const kc = Math.min(cw / vw, ch / vh), kv = Math.max(cw / vw, ch / vh); fit = kv / kc <= 1.06 ? 'cover' : 'contain'; }
    if (fit !== 'fill') { const k = fit === 'cover' ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh); w = Math.round(vw * k); h = Math.round(vh * k); }
    gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(Math.round((cw - w) / 2), Math.round((ch - h) / 2), w, h);
    gl.uniform2f(r.u.px, 1 / vw, 1 / vh);
    gl.uniform1f(r.u.sharp, enhSettings.strength);
    gl.uniform1f(r.u.vivid, enhSettings.vivid ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function attachGL(v) {
    if (!v.requestVideoFrameCallback || !v.parentElement) return false;
    const canvas = document.createElement('canvas');
    canvas.id = 'plex-float-enhance';
    canvas.setAttribute('aria-hidden', 'true');
    const r = glInit(canvas, v);
    if (!r) return false;
    v.parentElement.insertBefore(canvas, v.nextSibling);
    enh = Object.assign(r, { mode: 'gl', video: v, cb: 0, frames: 0, slow: 0, times: [], prevOpacity: v.style.opacity, hidden: false });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (enh && enh.canvas === canvas) enhanceDisable('Enhance turned off: the graphics card reset.'); });
    addEventListener('resize', enhanceResize);
    document.addEventListener('fullscreenchange', enhanceResize, true);
    enhancePlace();
    enhanceDraw();
    if (!enh.hidden) enh.cb = v.requestVideoFrameCallback(enhanceFrame);
    if (!pop) toast('Enhance on.');
    return true;
  }
  function attachCss(v) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.id = 'plex-float-svg';
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    const filter = document.createElementNS(NS, 'filter'); filter.id = 'plex-float-sharpen';
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const conv = document.createElementNS(NS, 'feConvolveMatrix');
    conv.setAttribute('order', '3'); conv.setAttribute('preserveAlpha', 'true');
    filter.append(conv); svg.append(filter); document.body.append(svg);
    enh = { mode: 'css', video: v, svg, conv, prevFilter: v.style.filter, dropTimer: 0, lastQ: null };
    enhanceSettingsChanged();
    // Breaker: if the browser starts dropping lots of frames, switch it off.
    enh.dropTimer = setInterval(() => {
      if (!enh || enh.mode !== 'css') return;
      const q = enh.video.getVideoPlaybackQuality && enh.video.getVideoPlaybackQuality();
      if (!q) return;
      if (enh.lastQ && !enh.video.paused) {
        const total = q.totalVideoFrames - enh.lastQ.totalVideoFrames, dropped = q.droppedVideoFrames - enh.lastQ.droppedVideoFrames;
        if (total > 30 && dropped / total > 0.2) { enhanceDisable('Enhance turned off: it was making the video stutter.'); return; }
      }
      enh.lastQ = { totalVideoFrames: q.totalVideoFrames, droppedVideoFrames: q.droppedVideoFrames };
    }, 3000);
    toast('Enhance on (lighter mode: this stream comes from another server, so the full GPU sharpen can’t read it).');
    return true;
  }
  function enhanceSettingsChanged() {
    if (!enh) return;
    if (enh.mode === 'css') {
      const k = (0.15 + enhSettings.strength * 0.6).toFixed(3), c = (1 + 4 * k).toFixed(3);
      enh.conv.setAttribute('kernelMatrix', `0 -${k} 0 -${k} ${c} -${k} 0 -${k} 0`);
      const f = 'url("#plex-float-sharpen")' + (enhSettings.vivid ? ' contrast(1.05) saturate(1.12)' : '');
      if (enh.video.style.filter !== f) enh.video.style.filter = f;
    } else if (pop) { pop.dirty = true; popKick(pop); }
    else if (enh.video.paused) enhanceDraw();
  }
  function enhanceResize() { if (enh && enh.mode === 'gl') { enhancePlace(); if (enh.video.paused) enhanceDraw(); } }
  function enhancePlace() {
    const e = enh, v = e.video, c = e.canvas;
    const dpr = devicePixelRatio || 1;
    let w = Math.max(1, Math.round(v.offsetWidth * dpr)), h = Math.max(1, Math.round(v.offsetHeight * dpr));
    const cap = 2560 * 1440;
    if (w * h > cap) { const k = Math.sqrt(cap / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const st = `position:absolute;left:${v.offsetLeft}px;top:${v.offsetTop}px;width:${v.offsetWidth}px;height:${v.offsetHeight}px;pointer-events:none;z-index:${getComputedStyle(v).zIndex === 'auto' ? 'auto' : getComputedStyle(v).zIndex};background:#000;${e.hidden ? 'visibility:hidden;' : ''}`;
    if (c.style.cssText !== st) c.style.cssText = st;
    e.boxKey = v.offsetLeft + ',' + v.offsetTop + ',' + v.offsetWidth + ',' + v.offsetHeight;
    e.fit = getComputedStyle(v).objectFit;
    if (e.ph) placeholderPlace(e);
  }
  // "Playing in popout" card over the tab video while the enhanced popout is open (1.2.2). It covers
  // exactly the video's box (same geometry as the canvas) and only the button takes clicks, so Plex's
  // own controls and click-to-pause keep working underneath. The video element itself stays where it
  // is, playing with its audio, just invisible (opacity 0).
  function placeholderPlace(e) {
    const v = e.video, ph = e.ph;
    const z = getComputedStyle(v).zIndex;
    const st = `position:absolute;left:${v.offsetLeft}px;top:${v.offsetTop}px;width:${v.offsetWidth}px;height:${v.offsetHeight}px;z-index:${z === 'auto' ? 'auto' : z};background:#0b0b0d;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#c9c9cf;font:600 16px/1.3 system-ui,sans-serif;text-align:center;user-select:none;`;
    if (ph.style.cssText !== st) ph.style.cssText = st;
  }
  function placeholderShow(e, on) {
    if (on && !e.ph) {
      const ph = document.createElement('div');
      ph.id = 'plex-float-popout-note'; ph.setAttribute('aria-hidden', 'true');
      const t = document.createElement('div'); t.textContent = 'Playing in popout'; t.style.cssText = 'font-size:18px;color:#e5e5ea';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Back to tab';
      b.style.cssText = 'pointer-events:auto;cursor:pointer;appearance:none;border:1px solid #ffffff30;border-radius:6px;background:#ffffff12;color:#eee;padding:7px 14px;font:600 13px/1.2 system-ui,sans-serif;';
      b.addEventListener('click', ev => { ev.stopPropagation(); popTeardown(); });
      ph.append(t, b);
      e.ph = ph;
      e.video.parentElement.insertBefore(ph, e.canvas.nextSibling);
      placeholderPlace(e);
      // Keep the card on the video if the player is resized while popped out (event based, no polling).
      if (typeof ResizeObserver === 'function') { e.ro = new ResizeObserver(() => { if (enh === e && e.ph) { enhancePlace(); } }); e.ro.observe(e.video); }
    } else if (!on && e.ph) {
      try { if (e.ro) e.ro.disconnect(); } catch {}
      e.ro = null; e.ph.remove(); e.ph = null;
    }
  }
  function enhanceDraw() {
    const e = enh;
    if (!e || e.mode !== 'gl') return;
    const v = e.video;
    // While popped out the tab does not draw. Native video popout: show the plain <video> again so
    // Chrome's own "playing in picture-in-picture" notice shows. Plexbord's enhanced popout (1.2.2):
    // the tab shows a dark "Playing in popout" card instead; the video stays in place (audio keeps
    // playing from it) but invisible, and the tab canvas stays hidden and idle.
    const native = document.pictureInPictureElement === v;
    const popped = !!pop && !native;
    const pip = native || popped;
    if (pip !== e.hidden) {
      e.hidden = pip;
      e.canvas.style.visibility = pip ? 'hidden' : 'visible';
    }
    const wantOpacity = native ? e.prevOpacity : '0';
    if (v.style.opacity !== wantOpacity) v.style.opacity = wantOpacity;
    if (!!e.ph !== popped) placeholderShow(e, popped);
    if (pip || !v.videoWidth) return;
    const t0 = performance.now();
    try { glDraw(e, v, e.fit); }
    catch { enhanceDisable('Enhance turned off: this video can’t be read.'); return; }
    const dt = performance.now() - t0;
    e.times.push(dt); if (e.times.length > 90) e.times.shift();
    e.lastDraw = dt;
  }
  function enhanceFrame() {
    const e = enh;
    if (!e || e.mode !== 'gl') return;
    e.cb = 0;
    if (!e.canvas.isConnected || !e.video.isConnected) { const v = currentVideo(); if (v) enhanceAttach(v); else enhanceDisable(); return; }
    e.frames++;
    if (e.frames % 30 === 0) {
      const v = e.video;
      if (e.boxKey !== v.offsetLeft + ',' + v.offsetTop + ',' + v.offsetWidth + ',' + v.offsetHeight) enhancePlace();
      // Breaker: average CPU-side draw time above 12 ms means we're hurting playback.
      if (e.times.length >= 60) {
        const avg = e.times.reduce((a, b) => a + b, 0) / e.times.length;
        if (avg > 12) { enhanceDisable('Enhance turned off: your device couldn’t keep up with it.'); return; }
      }
    }
    enhanceDraw();
    // Popped out: the tab canvas is idle, so stop the callback loop (it is re-armed on leave).
    if (enh === e && !e.hidden) e.cb = e.video.requestVideoFrameCallback(enhanceFrame);
  }
  // A new episode/element while Enhance is on: move onto it.
  function enhanceFollow(v) {
    if (!enh || !isMainVideo(v) || enh.video === v) return;
    enhanceAttach(v);
  }
  // Re-arm the frame callback after pause/seek (rVFC keeps going on its own while playing).
  function enhanceKick(v) {
    if (enh && enh.mode === 'gl' && enh.video === v && !enh.cb && !enh.hidden) enh.cb = v.requestVideoFrameCallback(enhanceFrame);
  }

  // ---- Enhanced popout (1.2.1) ------------------------------------------------------------------
  // Chrome's native video popout always shows the raw <video>, so Enhance has no effect there. When
  // Enhance is on and you press Float, Plexbord opens a Document Picture-in-Picture window and draws
  // the sharpened picture into its own canvas, with small controls. The tab's video keeps playing
  // (so audio, volume boost, Sleepy mode and speed all work as before). Without Document PiP (older
  // Chrome, or an http:// Plex address, which Chrome treats as insecure) it falls back to a
  // captureStream() video in the native popout. With Enhance off, none of this code runs.
  //   doc kind:   the PiP window's own requestAnimationFrame drives drawing (it keeps firing while the
  //               Plex tab is hidden); the loop only runs while the video is playing.
  //   proxy kind: the tab's requestVideoFrameCallback while the tab is visible, a short timer while
  //               it is hidden; also only while playing.
  let pop = null;
  const isPopped = () => !!document.pictureInPictureElement || !!pop;
  const fmtTime = t => {
    t = Math.max(0, Math.floor(+t || 0));
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  };
  const POP_SVG = {
    play: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" fill="currentColor"/></svg>',
    vol: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    mute: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M13 4h7v7M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const POP_CSS = `
html,body{margin:0;padding:0;border:0;width:100%;height:100%;background:#000;overflow:hidden;color:#eee;color-scheme:dark;font:12px/1.3 system-ui,sans-serif;user-select:none}
#stage{position:fixed;left:0;top:0;right:0;bottom:0;margin:0;padding:0;background:#000;overflow:hidden}
canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block;border:0;margin:0;padding:0;background:#000}
.bar{position:absolute;left:0;right:0;bottom:0;padding:22px 10px 8px;box-sizing:border-box;background:linear-gradient(transparent,rgba(0,0,0,.8));opacity:0;visibility:hidden;pointer-events:none;transition:opacity .2s,visibility 0s linear .2s;display:flex;flex-direction:column;gap:2px}
body:hover .bar{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .2s,visibility 0s}
.row{display:flex;align-items:center;gap:6px;min-width:0}
.sp{flex:1}
button{appearance:none;border:0;background:transparent;color:#eee;border-radius:5px;height:28px;min-width:28px;padding:0 6px;font:600 12px system-ui,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px}
button:hover{background:rgba(255,255,255,.18)}
input[type=range]{accent-color:#e5a00d;margin:0;cursor:pointer;min-width:0}
.seek{flex:1}
.vol{width:64px}
.t{font-variant-numeric:tabular-nums;color:#ccc;white-space:nowrap}
.spd{color:#e5a00d;font-weight:600;min-width:34px;text-align:center}
`;
  function popBuildUI(win, kindHandlers) {
    const d = win.document;
    d.title = 'Plexbord';
    try { const sheet = new win.CSSStyleSheet(); sheet.replaceSync(POP_CSS); d.adoptedStyleSheets = [sheet]; }
    catch { const st = d.createElement('style'); st.textContent = POP_CSS; d.head.append(st); }
    const mk = (tag, cls, parent) => { const el = d.createElement(tag); if (cls) el.className = cls; if (parent) parent.append(el); return el; };
    const btn = (label, title, parent, fn) => { const b = mk('button', '', parent); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); if (label.startsWith('<')) b.innerHTML = label; else b.textContent = label; b.addEventListener('click', e => { e.stopPropagation(); fn(); }); return b; };
    const stage = mk('div'); stage.id = 'stage'; d.body.append(stage);
    const canvas = mk('canvas', '', stage);
    const bar = mk('div', 'bar', stage);
    const r1 = mk('div', 'row', bar);
    const cur = mk('span', 't', r1); cur.textContent = '0:00';
    const seek = mk('input', 'seek', r1); seek.type = 'range'; seek.min = 0; seek.max = 0; seek.step = 0.1; seek.value = 0; seek.setAttribute('aria-label', 'Seek');
    const dur = mk('span', 't', r1); dur.textContent = '0:00';
    const r2 = mk('div', 'row', bar);
    const back10 = btn('−10', 'Back 10 seconds', r2, () => kindHandlers.skip(-10));
    const play = btn(POP_SVG.play, 'Play / pause', r2, () => kindHandlers.toggle());
    const fwd10 = btn('+10', 'Forward 10 seconds', r2, () => kindHandlers.skip(10));
    mk('span', 'sp', r2);
    const mute = btn(POP_SVG.vol, 'Mute', r2, () => kindHandlers.mute());
    const vol = mk('input', 'vol', r2); vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = 0.05; vol.value = 1; vol.setAttribute('aria-label', 'Volume');
    const spd = mk('span', 'spd', r2); spd.title = 'Playback speed (change it in the Plex tab)'; spd.textContent = '1×';
    const home = btn(POP_SVG.back + '<span>Back to tab</span>', 'Back to tab', r2, () => kindHandlers.home());
    stage.addEventListener('click', e => { if (e.target === stage || e.target === canvas) kindHandlers.toggle(); });
    seek.addEventListener('input', () => { cur.textContent = fmtTime(seek.value); kindHandlers.seeking(true); });
    seek.addEventListener('change', () => { kindHandlers.seekTo(+seek.value); kindHandlers.seeking(false); });
    vol.addEventListener('input', () => kindHandlers.volume(+vol.value));
    win.addEventListener('keydown', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); kindHandlers.toggle(); }
      else if (e.key === 'ArrowLeft' || e.key === 'j') { e.preventDefault(); kindHandlers.skip(-10); }
      else if (e.key === 'ArrowRight' || e.key === 'l') { e.preventDefault(); kindHandlers.skip(10); }
      else if (e.key === 'm') { e.preventDefault(); kindHandlers.mute(); }
    });
    return { canvas, play, mute, vol, spd, seek, cur, dur, body: d.body };
  }
  // Reflect the source video's state in the popout controls. Called from media events (timeupdate is ~4/s).
  function popSync(p) {
    const u = p.ui; if (!u) return;
    const v = p.v;
    const paused = v.paused;
    if (u.play.dataset.s !== (paused ? 'p' : 'r')) { u.play.dataset.s = paused ? 'p' : 'r'; u.play.innerHTML = paused ? POP_SVG.play : POP_SVG.pause; u.body.classList.toggle('paused', paused); }
    const muted = v.muted || v.volume === 0;
    if (u.mute.dataset.s !== (muted ? 'm' : 'u')) { u.mute.dataset.s = muted ? 'm' : 'u'; u.mute.innerHTML = muted ? POP_SVG.mute : POP_SVG.vol; }
    if (!p.dragVol) { const vv = v.muted ? 0 : v.volume; if (+u.vol.value !== vv) u.vol.value = vv; }
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    if (+u.seek.max !== d) { u.seek.max = d; u.seek.disabled = !d; u.dur.textContent = fmtTime(d); }
    if (!p.seeking) { u.seek.value = v.currentTime; u.cur.textContent = fmtTime(v.currentTime); }
    const rate = fmt(v.playbackRate);
    if (u.spd.textContent !== rate) u.spd.textContent = rate;
  }
  const POP_EVENTS = ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'ratechange', 'loadedmetadata', 'emptied', 'ended'];
  const POP_KICK_EVENTS = ['play', 'playing', 'seeked', 'loadeddata', 'canplay'];
  function popBind(p, v) {
    p.v = v;
    p.onSync = () => popSync(p);
    p.onKick = () => { p.dirty = true; popKick(p); };
    for (const t of POP_EVENTS) v.addEventListener(t, p.onSync);
    for (const t of POP_KICK_EVENTS) v.addEventListener(t, p.onKick);
    // The tab's video is invisible while the enhanced popout is open. Chrome presents frames for an
    // invisible video only in slow batches (about 4 a second) unless something is waiting for them, so
    // keep one frame callback waiting on it. It only wakes the popout loop; the drawing itself
    // still happens in the popout window's own animation frame.
    if (p.win && v.requestVideoFrameCallback) {
      const onFrame = () => { p.vcb = 0; if (pop !== p || p.v !== v) return; popKick(p); p.vcb = v.requestVideoFrameCallback(onFrame); };
      p.vcb = v.requestVideoFrameCallback(onFrame);
    }
    if (p.proxy) {
      p.onSrcPause = () => { if (!p.proxy.paused) p.proxy.pause(); };
      p.onSrcPlay = () => { if (p.proxy.paused) p.proxy.play().catch(() => {}); };
      v.addEventListener('pause', p.onSrcPause); v.addEventListener('play', p.onSrcPlay);
    }
  }
  function popUnbind(p) {
    const v = p.v; if (!v) return;
    for (const t of POP_EVENTS) v.removeEventListener(t, p.onSync);
    for (const t of POP_KICK_EVENTS) v.removeEventListener(t, p.onKick);
    if (p.vcb) { try { v.cancelVideoFrameCallback(p.vcb); } catch {} p.vcb = 0; }
    if (p.proxy) { v.removeEventListener('pause', p.onSrcPause); v.removeEventListener('play', p.onSrcPlay); }
  }
  function popPlace(p) {
    const c = p.r.canvas, v = p.v;
    let w, h;
    if (p.win) { const dpr = p.win.devicePixelRatio || 1; w = Math.max(1, Math.round(p.win.innerWidth * dpr)); h = Math.max(1, Math.round(p.win.innerHeight * dpr)); }
    else { w = v.videoWidth || 640; h = v.videoHeight || 360; }
    const cap = 2560 * 1440;
    if (w * h > cap) { const k = Math.sqrt(cap / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
  }
  function popKick(p) {
    if (pop !== p) return;
    if (p.win) { if (!p.raf) p.raf = p.win.requestAnimationFrame(popTick); }
    else popSchedule(p);
  }
  function popDraw(p) {
    const v = p.v;
    if (!v.videoWidth) return true;
    const t0 = performance.now();
    try { glDraw(p.r, v, p.win ? 'soft' : 'fill'); }
    catch { enhanceDisable('Enhance turned off: this video can’t be read.'); return false; }
    if (p.track && p.track.requestFrame) p.track.requestFrame();
    const dt = performance.now() - t0;
    p.times.push(dt); if (p.times.length > 90) p.times.shift();
    if (++p.frames % 30 === 0 && p.times.length >= 60) {
      const avg = p.times.reduce((a, b) => a + b, 0) / p.times.length;
      if (avg > 12) { enhanceDisable('Enhance turned off: your device couldn’t keep up with it.'); return false; }
    }
    return true;
  }
  function popFrameStep(p) {
    const v = p.v;
    if (p.placeDirty) { popPlace(p); p.placeDirty = false; p.dirty = true; }
    const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames : -1;
    if (p.dirty || q !== p.lastFrames) {
      p.lastFrames = q; p.dirty = false;
      if (!popDraw(p)) return false;
    }
    return true;
  }
  // doc kind: the popout window's own animation frames
  function popTick() {
    const p = pop; if (!p || !p.win) return;
    p.raf = 0;
    if (!popFrameStep(p) || pop !== p) return;
    if (!p.v.paused && !p.v.ended) p.raf = p.win.requestAnimationFrame(popTick);
  }
  // proxy kind: video frames while the tab is visible, a short timer while it is hidden
  function popSchedule(p) {
    if (p.cb || p.timer) return;
    const v = p.v;
    if (document.visibilityState === 'visible' && v.requestVideoFrameCallback) p.cb = v.requestVideoFrameCallback(() => popProxyTick(p));
    else p.timer = setTimeout(() => popProxyTick(p), 16);
  }
  function popProxyTick(p) {
    p.cb = 0; p.timer = 0;
    if (pop !== p) return;
    if (!popFrameStep(p) || pop !== p) return;
    if (!p.v.paused && !p.v.ended) popSchedule(p);
  }
  function popCancelLoops(p) {
    if (p.raf && p.win) { try { p.win.cancelAnimationFrame(p.raf); } catch {} }
    if (p.cb) { try { p.v.cancelVideoFrameCallback(p.cb); } catch {} }
    clearTimeout(p.timer);
    p.raf = p.cb = p.timer = 0;
  }
  function popTeardown() {
    const p = pop; if (!p) return;
    pop = null;
    popCancelLoops(p); popUnbind(p); try { if (p.win) p.win.clearTimeout(p.fitTimer); } catch {}
    try { removeEventListener('visibilitychange', p.onVis); document.removeEventListener('visibilitychange', p.onVis); } catch {}
    try { const lose = p.r && p.r.gl && p.r.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch {}
    if (p.win) { try { p.win.removeEventListener('pagehide', p.onHide); p.win.close(); } catch {} }
    if (p.proxy) {
      try { if (document.pictureInPictureElement === p.proxy) document.exitPictureInPicture().catch(() => {}); } catch {}
      try { p.proxy.pause(); p.stream && p.stream.getTracks().forEach(t => t.stop()); p.proxy.srcObject = null; p.proxy.remove(); } catch {}
    }
    // Back in the tab: remove the "Playing in popout" card and show the sharpened canvas again.
    if (enh && enh.mode === 'gl') { enhanceDraw(); enhanceKick(enh.video); }
    refreshToolsUI();
    state();
  }
  // New episode / element while popped out: follow it.
  function popRebind(v) {
    const p = pop; if (!p || p.v === v) return;
    popUnbind(p); popBind(p, v);
    p.lastFrames = -1; p.dirty = true; p.placeDirty = true;
    popSync(p); popKick(p);
    if (p.win) { try { p.win.clearTimeout(p.fitTimer); p.fitTimer = p.win.setTimeout(() => { if (pop === p) popFitWindow(p); }, 500); } catch {} }
  }
  function popHandlers(getP) {
    const V = () => { const p = getP(); return p && p.v; };
    return {
      toggle() { const v = V(); if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); },
      skip(dt) { const v = V(); if (!v || !Number.isFinite(v.duration)) return; v.currentTime = Math.min(Math.max(0, v.currentTime + dt), v.duration); },
      seekTo(t) { const v = V(); if (v && Number.isFinite(t)) v.currentTime = t; },
      seeking(on) { const p = getP(); if (p) p.seeking = on; },
      mute() { const v = V(); if (!v) return; if (v.muted || v.volume === 0) { v.muted = false; if (v.volume === 0) v.volume = 0.5; } else v.muted = true; },
      volume(x) { const v = V(); if (!v) return; v.muted = x === 0; v.volume = x; },
      home() {
        try { chrome.runtime.sendMessage({ type: 'FLOAT_FOCUS_TAB' }).catch(() => {}); } catch {}
        popTeardown();
      }
    };
  }
  // Make the popout window the same shape as the video (like the native popout, which locks its aspect
  // ratio). Chrome may round or clamp the requested size, and the user can drag it to any shape; where
  // the browser lets us (it needs a recent click), nudge the height to match. Each user resize gets at
  // most one correction, and we give up quietly if Chrome refuses.
  function popFitWindow(p) {
    const win = p.win, v = p.v;
    if (!win || !v || !v.videoWidth || p.noFit) return;
    const a = v.videoWidth / v.videoHeight;
    const iw = win.innerWidth, ih = win.innerHeight;
    if (!iw || !ih || Math.abs(iw / ih - a) / a < 0.005) return;
    const dh = Math.round(iw / a) - ih;
    if (!dh) return;
    try { win.resizeBy(0, dh); } catch { p.noFit = true; }
  }
  async function openDocPip(v) {
    const aspect = (v.videoWidth || 16) / (v.videoHeight || 9);
    let w = Math.min(640, Math.round((screen.availWidth || 1280) * 0.4)); w = Math.max(w, 360);
    const h = Math.round(w / aspect);
    const win = await documentPictureInPicture.requestWindow({ width: w, height: h, disallowReturnToOpener: true });
    let p = null;
    try {
      const handlers = popHandlers(() => p);
      const ui = popBuildUI(win, handlers);
      const r = glInit(ui.canvas, v);
      if (!r) throw new Error('webgl');
      p = { win, ui, r, v: null, raf: 0, cb: 0, timer: 0, dirty: true, placeDirty: true, lastFrames: -1, times: [], frames: 0, seeking: false };
      p.onHide = () => { if (pop === p) { popTeardown(); } };
      win.addEventListener('pagehide', p.onHide);
      win.addEventListener('resize', () => {
        if (pop !== p) return;
        p.placeDirty = true; popKick(p);
        win.clearTimeout(p.fitTimer); p.fitTimer = win.setTimeout(() => { if (pop === p) popFitWindow(p); }, 250);
      });
      return p;
    } catch (e) { try { win.close(); } catch {} return null; }
  }
  async function openProxyPip(v) {
    if (!document.pictureInPictureEnabled) throw new DOMException('Picture-in-Picture is disabled', 'NotSupportedError');
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    const r = glInit(canvas, v);
    if (!r) throw new DOMException('no webgl', 'NotSupportedError');
    const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0];
    const proxy = document.createElement('video');
    proxy.id = 'plex-float-proxy'; proxy.muted = true; proxy.playsInline = true; proxy.srcObject = stream;
    proxy.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;';
    document.body.append(proxy);
    const p = { proxy, stream, track, r, v: null, cb: 0, timer: 0, dirty: true, lastFrames: -1, times: [], frames: 0, seeking: false };
    try {
      p.v = v; popPlace(p); p.v = null;
      glDraw(r, v, 'fill'); track.requestFrame();
      await proxy.play();
      await proxy.requestPictureInPicture();
    } catch (e) { popTeardownProxyOnly(p); throw e; }
    return p;                                        // caller installs it through popInstall
  }
  function popTeardownProxyOnly(p) {
    try { p.stream.getTracks().forEach(t => t.stop()); p.proxy.remove(); } catch {}
    try { p.r.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  }
  function popInstall(p, v) {
    pop = p;
    popBind(p, v);
    if (p.proxy) {
      p.proxy.addEventListener('pause', () => { if (pop === p && !v.paused && p.v === v) p.v.pause(); });
      p.proxy.addEventListener('play', () => { if (pop === p && p.v.paused) p.v.play().catch(() => {}); });
      p.onVis = () => { if (pop !== p) return; popCancelLoops(p); p.dirty = true; popKick(p); };
      document.addEventListener('visibilitychange', p.onVis);
    }
    enhanceDraw();                                   // hides the tab canvas and video, shows the "Playing in popout" card
    popSync(p); popKick(p);
    if (p.win) { p.placeDirty = true; popFitWindow(p); }
    refreshToolsUI();
  }
  // Called from Float (button, toolbar, shortcut) when Enhance is on. Returns true when the enhanced
  // popout opened, false to let the caller use the native popout. Throws for user-activation errors.
  async function popOpen(v) {
    if (!enh || enh.mode !== 'gl') {
      toast('Enhance can’t sharpen the popout for this stream (it comes from another server), so Float uses the normal popout.');
      return false;
    }
    if (pop) return true;
    let p = null;
    if (window.documentPictureInPicture && isSecureContext && !enhSettings.plain) {
      try { p = await openDocPip(v); }
      catch (e) { if (e && e.name === 'NotAllowedError') throw e; p = null; }
    }
    if (!p) {
      p = await openProxyPip(v);
      if (!enhSettings.plain) toast('Enhanced popout (basic controls): this page can’t use the newer popout window, so Chrome’s standard popout is showing the sharpened picture.');
    }
    if (pop) { try { popTeardown(); } catch {} }
    popInstall(p, v);
    return true;
  }
  globalThis.__plexFloatPop = {
    popped: () => !!pop,
    wanted: () => !!enh && !stopped,
    open: v => popOpen(v),
    close: async () => { popTeardown(); },
    // Diagnostics for the test harness: draw count and average CPU time per draw.
    stats: () => pop ? { kind: pop.win ? 'doc' : 'proxy', frames: pop.frames, avgMs: pop.times.length ? pop.times.reduce((a, b) => a + b, 0) / pop.times.length : 0, rafPending: !!pop.raf } : null
  };


  // ---- 1.0.0 launch button ---------------------------------------------------------------------
  // Find the row of icon buttons at the bottom-right of the Plex player.
  function findAnchor() {
    return null;
    const group = document.querySelector('[class*="PlayerControls-buttonGroupRight"]');
    if (group && group.firstElementChild) return group.firstElementChild;
    const candidates = [...document.querySelectorAll('button')].filter(b => {
      if (b.id === 'plex-float-button') return false;
      const label = b.getAttribute('aria-label') || b.title || '';
      if (!LABEL_RE.test(label.trim())) return false;
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.top > innerHeight * 0.7 && r.left > innerWidth * 0.5;
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return candidates[0];
  }
  function makeButton(anchor) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = 'plex-float-button';
    el.innerHTML = ICON;
    el.addEventListener('click', onClick);
    el.addEventListener('mousedown', e => e.stopPropagation());
    if (anchor) el.className = anchor.className + ' plex-float-inline';
    else el.className = 'plex-float-fixed';
    return el;
  }
  function reveal() {
    if (!button || !button.classList.contains('plex-float-fixed')) return;
    for (const el of [button, speedBtn, toolsBtn]) if (el && !el.classList.contains('plex-float-visible')) el.classList.add('plex-float-visible');
    // Re-arm the hide timer at most 5 times a second, not on every mouse event.
    const now = performance.now();
    if (hideTimer && now - lastReveal < 200) return;
    lastReveal = now;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = 0;
      if (!button) return;
      if ([button, speedBtn, toolsBtn].some(el => el && el.matches(':hover')) || menu || panel) return;
      for (const el of [button, speedBtn, toolsBtn]) if (el) el.classList.remove('plex-float-visible');
    }, 3000);
  }
  function reconcile() {
    const active = controller.supported() || isPopped();
    if (!active) {
      closeMenu(); closePanel();
      if (button) { button.remove(); button = null; }
      if (speedBtn) { speedBtn.remove(); speedBtn = null; }
      if (toolsBtn) { toolsBtn.remove(); toolsBtn = null; }
      return;
    }
    const anchor = findAnchor();
    const wantInline = !!anchor;
    const isInline = button && button.classList.contains('plex-float-inline');
    if (!button || !button.isConnected || isInline !== wantInline) {
      if (button) button.remove();
      button = makeButton(anchor);
      if (anchor) anchor.parentElement.insertBefore(button, anchor);
      else document.body.append(button);
    } else if (anchor && button.nextElementSibling !== anchor && button.parentElement === anchor.parentElement) {
      anchor.parentElement.insertBefore(button, anchor);
    } else if (anchor && button.parentElement !== anchor.parentElement) {
      anchor.parentElement.insertBefore(button, anchor);
    }
    ensureSpeed(anchor);
    const popped = isPopped();
    const label = popped ? 'Return video to tab (Alt+Shift+P)' : 'Float video (Alt+Shift+P)';
    if (button.title !== label) {
      button.title = label;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(popped));
    }
    sleepyWatchUpNext();
    // 1.0.0 revealed a freshly created button on the same mouse event; keep that when the mouse is active.
    if (performance.now() - lastMouse < 3000) reveal();
  }

  // ---- scheduling: throttled, and blind to our own DOM changes ---------------------------------
  let timer = 0, lastRun = 0;
  const runs = [];
  function guarded() {
    const now = performance.now();
    prune(runs, now, 2000);
    runs.push(now);
    if (runs.length > 12) { trip(); return; }   // can't happen at 1 run / 250 ms; belt and braces
    reconcile();
  }
  function schedule() {
    if (timer || stopped) return;
    const wait = Math.max(0, lastRun + RECONCILE_MIN_MS - performance.now());
    timer = setTimeout(() => { timer = 0; lastRun = performance.now(); guarded(); }, wait);
  }
  function trip() {
    // Circuit breaker: something is making us loop. Fall back to the plain 1.0.0 Float button.
    stopped = true;
    try { mo.disconnect(); } catch {}
    closeMenu(); closePanel(); if (pop) popTeardown(); enhanceOff();
    if (speedBtn) { speedBtn.remove(); speedBtn = null; }
    if (toolsBtn) { toolsBtn.remove(); toolsBtn = null; }
    try { console.warn('[Plexbord] extra controls disabled: runaway updates detected.'); } catch {}
  }
  const ours = n => {
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    return !!(el && el.closest && el.closest(OURS));
  };
  const relevant = rec => {
    if (ours(rec.target)) return false;
    const count = rec.addedNodes.length + rec.removedNodes.length;
    if (!count) return true;
    for (const n of rec.addedNodes) if (!ours(n)) return true;
    for (const n of rec.removedNodes) if (!ours(n)) return true;
    return false;
  };
  const mo = new MutationObserver(records => { for (const r of records) if (relevant(r)) { schedule(); return; } });

  // Capture at the window so Plex's own handlers never see (or eat) clicks and keys on our controls.
  const hit = e => e.target && e.target.closest && e.target.closest('#plex-float-button, #plex-float-speed, #plex-float-speed-menu, #plex-float-tools, #plex-float-tools-panel');
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup'])
    window.addEventListener(type, e => { if (hit(e)) e.stopImmediatePropagation(); }, true);
  // Keys typed into the tools panel (slider arrows, space on a checkbox) must not reach Plex's shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress'])
    window.addEventListener(type, e => { if (e.target && e.target.closest && e.target.closest('#plex-float-tools-panel')) e.stopImmediatePropagation(); }, true);
  document.addEventListener('enterpictureinpicture', e => { state(); if (enh && enh.mode === 'gl') enhanceDraw(); }, true);
  document.addEventListener('leavepictureinpicture', e => {
    if (pop && pop.proxy && e.target === pop.proxy) popTeardown();    // user closed the captureStream popout
    state(); if (enh && enh.mode === 'gl') { enhanceDraw(); enhanceKick(enh.video); }
  }, true);
  // Mouse movement only reveals the buttons. It never runs reconcile (except to create the
  // buttons if they are missing, which is throttled like everything else).
  document.addEventListener('mousemove', () => { lastMouse = performance.now(); if (!button || !button.isConnected) schedule(); reveal(); }, true);
  document.addEventListener('keydown', reveal, true);
  // Media events don't bubble, so listen in the capture phase on the document.
  // Every feature handler returns immediately when that feature is off.
  for (const type of ['loadedmetadata', 'emptied'])
    document.addEventListener(type, e => { if (e.target && e.target.tagName === 'VIDEO') schedule(); }, true);
  document.addEventListener('loadstart', e => { if (e.target && e.target.tagName === 'VIDEO' && !isProxy(e.target)) boostCheckSourceChange(e.target); }, true);
  for (const type of ['play', 'loadeddata', 'canplay'])
    document.addEventListener(type, e => {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || isProxy(v)) return;
      applyLater(v);
      schedule();
      if (type !== 'canplay') {
        if (boost > 1) boostFollow(v);
        if (enh) { enhanceFollow(v); enhanceKick(v); }
        if (sleepy) sleepyMedia(e);
      }
    }, true);
  for (const type of ['playing', 'ended'])
    document.addEventListener(type, e => { if (sleepy && e.target && e.target.tagName === 'VIDEO' && !isProxy(e.target)) sleepyMedia(e); }, true);
  document.addEventListener('seeked', e => { if (enh && e.target === enh.video) enhanceKick(e.target); }, true);
  document.addEventListener('ratechange', e => {
    if (speed === 1 || rateDisabled || stopped) return;          // default behaviour: do nothing
    const v = e.target;
    if (v && v.tagName === 'VIDEO' && Math.abs(v.playbackRate - speed) >= 0.001) applyLater(v);
  }, true);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'FLOAT_ERROR') toast(message.error);
  });
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[SPEED_KEY]) return;
      const n = Number(changes[SPEED_KEY].newValue);
      if (!SPEEDS.includes(n) || n === speed) return;
      speed = n;
      refreshSpeedUI();
      setRate(currentVideo(), true);
    });
    chrome.storage.local.get([SPEED_KEY, ENH_KEY]).then(data => {
      const n = Number(data && data[SPEED_KEY]);
      if (SPEEDS.includes(n) && n !== 1 && n !== speed) {
        speed = n;
        refreshSpeedUI();
        const v = currentVideo();
        if (v) applyLater(v);
      }
      const es = data && data[ENH_KEY];
      if (es && typeof es === 'object') {
        if (Number.isFinite(+es.strength)) enhSettings.strength = Math.min(1, Math.max(0, +es.strength));
        enhSettings.vivid = !!es.vivid;
        enhSettings.plain = !!es.plain;
      }
    }).catch(() => {});
  } catch {}
  state();
})();
