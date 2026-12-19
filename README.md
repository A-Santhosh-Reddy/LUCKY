# Lucky

**Passcode-Protected Local Video & Audio Playback Controls (Chrome · Manifest V3)**

Lucky (`v4.0.0`) is a lightweight Chrome extension with a tactile Claymorphism popup and optional floating page mini bar for standard local media controls—playback speeds up to `16×`, Picture-in-Picture, keyboard shortcuts, toolbar speed badge, and all-frame media discovery—with no watch-time spoofing or tracking bypasses.

## Direct Download

**[Download Lucky.zip](https://github.com/A-Santhosh-Reddy/LUCKY/raw/main/Lucky.zip)** — standard unencrypted `.zip` archive (extension popup passcode: **`godseye`**).

## Installation (Windows & macOS)

1. Download **[Lucky.zip](https://github.com/A-Santhosh-Reddy/LUCKY/raw/main/Lucky.zip)** (or clone this repo).
2. Extract `Lucky.zip` anywhere.
3. Open `chrome://extensions` in Chrome (or any Chromium browser).
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
6. Click the **Lucky** four-leaf clover toolbar icon and enter passcode **`godseye`** to unlock.

## Features

- **Passcode lock:** Protected by SHA-256 passcode gate (`godseye`) with a quick lock button in the top bar.
- **Speed selector & toolbar badge:** Presets from `0.5×` to `16×` (`0.5×`, `1×`, `1.5×`, `2×`, `4×`, `8×`, `12×`, `16×`) with `−` / `+` fine stepping and a live speed badge on the toolbar icon.
- **On-page Clay mini bar:** Toggleable, draggable Shadow DOM floating controller synced with the popup so you can switch speeds, `Play`/`Pause`, or `PiP` directly on the page.
- **Keyboard shortcuts** (toggleable; ignored while typing in form fields):
  - `[` / `]` — decrease / increase playback speed
  - `R` — reset speed to `1×`
  - `K` — play / pause
  - `J` / `L` — seek backward / forward `10` seconds
  - `P` — toggle Picture-in-Picture
- **Detected media controls:** Discovers `<video>` and `<audio>` elements across the main page, open Shadow DOM roots, and accessible iframes, with inline `−10`, `Play`/`Pause`, `+10`, and `PiP` controls.
