# Plexbord

Plexbord (formerly **Plex Float**) is a Chrome/Brave extension (Manifest V3) that adds a few extras to the Plex web player: pop-out picture-in-picture, playback speed, volume boost, Sleepy mode, screenshots and Enhance (sharpening for older or blurry shows). Version 1.2.2.

Made by greybord. Not affiliated with Plex or Brave.

## Install

1. Open `brave://extensions` or `chrome://extensions`
2. Turn on Developer mode
3. Click **Load unpacked** and choose this folder
4. Refresh Plex, start playback, and move the mouse. Three buttons appear in the top-right: **tools** (sliders icon), **speed** (`1×`), and **Float**

You can also pop out with the toolbar icon or `Alt+Shift+P`.

To update an installed copy, open the extensions page, click **Reload** on Plexbord, then refresh Plex. Your saved speed carries over from Plex Float.

## Controls

```
[ tools ] [ 1× ] [ Float ]
```

- **Float** pops the video into a picture-in-picture window, or returns it to the tab.
- **Speed** shows the current rate. Click it to pick `0.5×` to `3×`. Your choice is saved and reapplied when Plex starts the next video, and pitch correction stays on.
- **Tools** opens a small panel with the options below. The button turns orange while any option is on.

There are no keyboard shortcuts on the page. Clicks inside the panel don't reach Plex, so they won't pause the video.

### Volume boost (100–300%)

This makes quiet shows louder. Drag the slider above 100%, and a limiter stops loud scenes from clipping. At 100% (the default) Plexbord doesn't touch the audio at all: the audio processing is only set up the first time you go above 100%. The setting lasts for the current page only and resets to 100% on refresh.

### Sleepy mode

Turn this on when you might fall asleep. The current episode finishes, **one** more episode autoplays, and then Plexbord pauses playback and cancels Plex's "up next" countdown. A small ☾ appears on the tools button while it's on. It turns itself off after it stops playback, and it's always off when you open Plex.

### Save screenshot

This saves a PNG of the current frame at the video's full resolution (not the window size), named like `Show Title - S01E02 - 00-12-34.png`.

### Enhance

This sharpens the picture on your graphics card (contrast-adaptive sharpening, similar to the "enhanced" video view in some browsers), with a **Strength** slider and an optional **Vivid colour** boost. Off (the default) means nothing is added to the page. It only redraws when a new video frame arrives, so a paused video costs nothing. If your device can't keep up, Enhance turns itself off and tells you. Strength and Vivid colour are remembered, but Enhance itself starts off each time.

#### Enhance in the popout (new in 1.2.1, tidied in 1.2.2)

Chrome's normal popout always shows the raw video, so it can't show the sharpened picture. So when **Enhance is on**, Float (the button, the toolbar icon or `Alt+Shift+P`) opens a small Plexbord window instead, built on Chrome's Document Picture-in-Picture (Chrome 116 or newer). It draws the sharpened picture and has its own controls:

```
[ sharpened video ]
0:09 ───────●─────────────────── 1:40
[−10] [▶/❚❚] [+10]        [🔊 ───●] 1× [↗ Back to tab]
```

- play/pause (or click the picture, or press Space), ±10 seconds (or the arrow keys), a seek bar, mute and volume, and the current speed. Change the speed from the Plex tab.
- **Back to tab** closes the window and brings the Plex tab to the front. Closing the window with its X also returns everything to normal.
- The picture fills the whole window edge to edge, like Chrome's own popout. The controls are an overlay that fades in only while the mouse is over the window and never take any space. If you drag the window to a different shape than the video you get black bars, as with any video; Chrome only locks the shape for its own popout.
- While the popout is open, the Plex tab shows a dark "Playing in popout" card (with a **Back to tab** button) instead of the picture, like Chrome's own popout. The video stays in the page, invisible, and keeps playing, so the sound plays once and volume boost, speed and Sleepy mode all work as before. Nothing draws in the tab while it's popped out.
- The popout keeps drawing when the Plex tab is in the background, because the popout window draws with its own animation frames. Drawing only runs while the video is playing.
- Turning Enhance off while popped out switches to Chrome's normal popout, and turning it on while Chrome's popout is open switches to the enhanced one, without stopping playback. The same slow-device cut-off protects the popout. If it trips, Plexbord turns Enhance off and tries to reopen the normal popout.
- **With Enhance off, Float is exactly the same Chrome popout as before.**

**Chrome-style popout (new in 1.2.2).** Chrome puts its own thin title bar (the site address and a close button) at the top of every Document Picture-in-Picture window, and a page can't remove it. If you'd rather have no bar, open the tools panel and tick **Chrome-style popout**. Float then uses Chrome's own popout window, which shows the sharpened picture edge to edge with Chrome's play/pause and Back to tab buttons (no seek bar, ±10s or volume in the window). It applies the next time you pop out, and the setting is remembered.

If Document Picture-in-Picture isn't available (an older Chrome, or Plex opened over plain `http://` on a LAN address, which Chrome treats as not secure), Plexbord falls back to showing the sharpened picture in Chrome's normal popout window. The controls are then Chrome's own (play/pause and back to tab) and play/pause is passed through to Plex.

## When Plex streams from another server

Sometimes Plex plays a video directly from a server address that's different from the page's address. In that case Chrome won't let extensions read the audio or the picture, so:

- **Volume boost** shows a message and stays at 100%. Normal volume keeps working, and the sound is never muted.
- **Screenshot** falls back to a screen capture of the video area. Chrome only allows this after you've used the Plexbord toolbar icon on that tab: click it twice (pop out, then back), then try again. These files end in `(screen).png` and are saved at screen size.
- **Enhance** uses a lighter CSS sharpen filter instead of the graphics-card version. That filter can't be carried into a popout window, so Float shows a message and uses Chrome's normal popout (without sharpening).

Videos that Plex streams through the page itself (most transcodes and the usual app.plex.tv playback) work with all features.

## Safety notes

- With every option off, Plexbord behaves exactly like Plex Float 1.1.1. It doesn't write the playback rate, change audio, add a canvas or touch video styles.
- Plexbord ignores changes to its own elements, updates at most 4 times a second, does no work while the mouse moves, and limits how often it writes anything to the video. If Plex keeps undoing a change, Plexbord stops fighting and leaves Plex in control. If something loops anyway, a safety switch turns the extras off and leaves just the Float button.
- Version 1.1.0 froze Plex for some users. 1.1.1 fixed that, and 1.2.x keeps the same protections for every new feature. The popout adds no timers or page watchers while it is closed, ignores mouse movement (its hover effect is pure CSS) and stops drawing while the video is paused.

## Privacy

Plexbord has no tracking, makes no network requests, and runs no remote code. The content script runs only on Plex web app URLs (`app.plex.tv` and `/web/` on local or remote Plex servers).

Permissions:

- `activeTab` and `scripting`, so the toolbar button can toggle picture-in-picture in the tab you choose. These also allow the screen-capture fallback for screenshots.
- `storage`, so your speed and Enhance settings are saved locally in the browser.

## Files

- `manifest.json`: extension manifest
- `pip.js`: popout controller (native popout, or hands over to the enhanced popout when Enhance is on)
- `content.js` and `player.css`: on-page buttons, speed, tools panel and features
- `background.js`: toolbar, shortcut, screenshot fallback and back-to-tab
- `activate.js`: toolbar entry point
- `icons/`: extension icons (the greybord pixel wizard with a Plex chevron)
