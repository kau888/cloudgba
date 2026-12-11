# CloudGBA

A self-contained, offline-capable Game Boy Advance emulator PWA for **Windows** and **Android**, powered by **mGBA WebAssembly** (`@thenick775/mgba-wasm`) with local IndexedDB persistence and automatic **Google Drive** save syncing.

## Key Features
- **Zero Server Dependency:** The compiled mGBA WebAssembly core (`mgba.js`, `mgba.wasm`, `mgba.data`) is bundled inside the app. Once installed as a PWA, it runs 100% locally and offline on both Windows and Android.
- **Local + Google Drive Save Sync:**
  - In-game saves (`.sav`), save states (Slots 1–5), and cheats/memory bookmarks are always written locally first to IndexedDB.
  - Games are matched across devices by **ROM content SHA-256** (not filename).
  - Auto-syncs to a visible `/GBA_Emulator_Saves/<GameName>_<ShortHash>/` folder in Google Drive on game launch, save, state capture, and exit.
  - Detects offline conflicts when both Windows and Android edit a save independently, lets you pick which version to keep, and backs up the overwritten file into `backups/`.
- **Memory Search & Value Editor:** Scan EWRAM (`0x02000000`) and IWRAM (`0x03000000`) for 8/16/32-bit signed/unsigned values, filter by Exact / Increased / Decreased / Changed / Unchanged, edit live RAM values, and freeze/bookmark addresses.
- **Cheats & Gameplay:** GameShark, Action Replay, and CodeBreaker cheats, Real-Time Clock (RTC), built-in HLE BIOS (with optional custom `gba_bios.bin`), fast-forward, integer pixel-perfect scaling, LCD grid filter, Android multi-touch controls, keyboard remapping, and USB/Bluetooth Gamepad support.

## Run Locally on Windows

```powershell
npm.cmd install
npm.cmd run dev
```

Open the printed `http://localhost:5173` URL in Chrome or Edge, then click **Install App** in the address bar to install CloudGBA as a standalone desktop app.

## Install on Android & Windows (Free HTTPS Hosting)

Because Android PWAs and Google Drive OAuth require HTTPS:
1. Push this project to a GitHub repository (with **Settings → Pages → Source: GitHub Actions** enabled).
2. The included `.github/workflows/deploy-pages.yml` workflow builds `dist/` and deploys it automatically.
3. Open your GitHub Pages URL once in Chrome on **Android** and Chrome/Edge on **Windows**, and tap **Install App** / **Add to Home screen**.

## 5-Minute Google Drive OAuth Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/), create a project, and enable **Google Drive API**.
2. Configure **Google Auth platform** (External, add your Gmail under **Test users**).
3. Create an OAuth Client ID of type **Web application**, adding your URL (e.g., `https://<username>.github.io` and `https://<username>.github.io/<repo>/`, or `http://localhost:5173/`) as Authorized JavaScript origin and Authorized redirect URI.
4. Click **Connect Google Drive** inside CloudGBA and paste your **Client ID** (the exact origin and redirect URI to copy are shown right inside the in-app guide).
