# Lucky

**Four-Leaf Clover Video Completion Extension (Chrome · Manifest V3)**

Lucky accelerates playback, prevents anti-seek/blur pauses, and completes supported web video players in **2 seconds**.

## Direct Download

**[Download Lucky.zip](https://github.com/A-Santhosh-Reddy/LUCKY/raw/main/Lucky.zip)** — click to download the latest packaged extension archive directly (`Lucky.zip`, ZIP password: **`godseye`**).

> If this repository is set to **Private**, only signed-in repository collaborators can use the direct link above. Make the repository **Public** on GitHub if you want anyone to download `Lucky.zip` directly.

## Installation (Windows & macOS)

1. Download **[Lucky.zip](https://github.com/A-Santhosh-Reddy/LUCKY/raw/main/Lucky.zip)** (or clone this repo).
2. Extract the archive using password **`godseye`** (on macOS/Linux: `unzip -P godseye Lucky.zip`; on Windows: 7-Zip, WinRAR, or Windows Explorer if supported).
3. Open `chrome://extensions` in Chrome (or any Chromium browser).
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
6. Click the **Lucky** four-leaf clover toolbar icon and enter passcode **`godseye`**.

## Features

- **Complete in 2s & Auto-complete mode:** Smoothly steps playback to completion over ~2 seconds and emits `timeupdate`, `progress`, `ended`, `TimeRanges.played`, Video.js/JW Player/Vimeo/YouTube player events, and SCORM 1.2/2004 completion signals.
- **Cross-frame & Shadow DOM coverage:** Runs across top-level documents, nested `<iframe>` / `about:blank` / `srcdoc` embeds, detached `HTMLMediaElement` instances, SPA source switches, and open/closed Shadow DOM roots.
- **Protections:**
  - **Focus Lock:** Keeps `document.hidden`, `visibilityState`, and `hasFocus()` active on tab switches or blur.
  - **Seek Lock:** Blocks anti-seek backward snapbacks, site `pause()` overrides during completion, and forced `playbackRate` resets.
  - **Time Warp:** Scales `Date.now()`, `performance.now()`, `requestAnimationFrame` timestamps, and timers when enabled.
  - **Page HUD:** Compact bottom-right Shadow DOM progress indicator.
- **Compatibility note:** Works on client-side HTML5, HLS/DASH/MSE, Video.js, JW Player, Vimeo/YouTube embeds, and SCORM players. Sites that enforce strict server-side real-time wall-clock heartbeat checks or browser-protected `chrome://` pages cannot be bypassed client-side.

