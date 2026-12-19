# Lucky

**Clean Local Video & Audio Playback Controls (Chrome · Manifest V3)**

Lucky is a lightweight Chrome extension with a tactile Claymorphism popup for standard local media controls—speed presets, volume/mute memory, keyboard shortcuts, and frame-level media controls—with no watch-time spoofing or tracking bypasses.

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
- **Speed selector:** Presets from `0.5×` to `16×` (`0.5×`, `1×`, `1.5×`, `2×`, `4×`, `8×`, `12×`, `16×`) with `−` / `+` fine stepping.
- **Volume & mute memory:** Adjust volume or mute directly from the popup, optionally persisted across pages via `chrome.storage.local`.
- **Keyboard shortcuts** (toggleable; ignored while typing in form fields):
  - `[` / `]` — decrease / increase playback speed
  - `R` — reset speed to `1×`
  - `K` — play / pause
  - `J` / `L` — seek backward / forward `10` seconds
  - `M` — toggle mute
- **Detected media controls:** Discovers `<video>` and `<audio>` elements across the main page, open Shadow DOM roots, and accessible iframes, with inline `−10`, `Play`/`Pause`, and `+10` controls.
