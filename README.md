# Notch Prompter 🏝️

> **Dynamic Island / Notch-Style Windows Desktop Teleprompter** with native **Windows Screen Capture Exclusion** (`SetWindowDisplayAffinity`).

Notch Prompter is a lightweight, minimal Windows desktop teleprompter application designed to sit directly underneath your webcam or screen notch at the top-centre of your display. It keeps your eye contact authentic and locked on the lens while remaining completely invisible to screen capture software (OBS Studio, Microsoft Teams, Zoom, Discord, Windows Game Bar, and screenshots).

---

## 🌟 Key Features

### 1. Dynamic Island / Notch-Style Floating Overlay
- **Capsule Aesthetic:** Sleek obsidian dark theme with rounded capsule edges (`border-radius: 28px`), backdrop glassmorphic blur, and subtle aura glow.
- **Top-Centre Positioning:** Positioned at the top of your chosen screen right under your webcam, eliminating the "reading from notes" eye angle.
- **3-Line Focus View:** Displays exactly three lines of text:
  - **Previous line:** Dimmed for context.
  - **Current line:** Center focal line highlighted in bright white with an active spotlight indicator.
  - **Next line:** Dimmed for anticipatory reading.
- **Smooth Speech-Paced Scrolling:** Calculates natural human speech cadence with punctation pauses based on your chosen WPM (Words Per Minute).
- **Always On Top:** Floating priority mode (`screen-saver` level) ensures it stays above full-screen windows and presentation slides.

### 2. Native Windows Screen Capture Privacy
- **`SetWindowDisplayAffinity` (`WDA_EXCLUDEFROMCAPTURE = 0x00000011`):** Calls Windows User32 native API in-process on the overlay's window handle (`HWND`).
- **Completely Hidden from Recordings:** The floating notch is physically visible to your eyes on your monitor, but Windows automatically omits it from:
  - OBS Studio / Streamlabs
  - Microsoft Teams screen sharing
  - Zoom screen sharing & recordings
  - Discord screen broadcasts
  - Windows Snipping Tool & Game Bar captures
- **Graceful Fallback:** Integrates Electron `setContentProtection(true)` for cross-platform compatibility.

### 3. Editor & Controls
- **Large Script Editor:** Paste or write scripts with word count, character count, and estimated speech duration.
- **Built-in Presets:** Quick one-click templates for Keynotes, YouTube/Social Hooks, and Team Updates.
- **Live Interactive Preview:** Live simulation right inside the editor so you can preview and test scrolling before launching to the screen.
- **Multi-Monitor Support:** Detects all connected screens and lets you pick which display to position the notch on.
- **Instant Persistence:** Automatically saves your script and customization settings to local storage.

### 4. Customization
- **Speed Slider:** 80 to 220 WPM (Words Per Minute).
- **Text Size:** 15px to 28px.
- **Line Height:** 1.2x to 2.0x.
- **Island Width:** 400px to 720px.
- **Island Opacity:** 40% to 100%.
- **Top Screen Distance (Offset):** 0px to 60px.
- **Spotlight & Border Glow Toggles.**

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| <kbd>Space</kbd> or <kbd>Alt+Space</kbd> | Play / Pause scrolling |
| <kbd>↑</kbd> or <kbd>Alt+Up</kbd> | Previous line / Speed up |
| <kbd>↓</kbd> or <kbd>Alt+Down</kbd> | Next line / Speed down |
| <kbd>R</kbd> or <kbd>Alt+R</kbd> | Restart script from beginning |
| <kbd>Esc</kbd> or <kbd>Alt+Esc</kbd> | Close overlay and return to script editor |

---

## 🚀 Running the Application

### Option A: Quick Launch
Double-click `run-prompter.bat` or run:
```powershell
.\run-prompter.ps1
```

### Option B: npm start
```bash
npm start
```

### Option C: Development Mode
```bash
# Terminal 1: Start Vite dev server
npm run dev

# Terminal 2: Start Electron
npm start
```

---

## 🛠️ Technology Stack
- **Desktop Framework:** Electron 34 with secure context bridge preload
- **Frontend UI:** React 18, TypeScript, Tailwind CSS v4, Lucide React
- **Build Tool:** Vite 6
- **Native Windows Interop:** In-process Win32 User32 API via `koffi` (`SetWindowDisplayAffinity` & `GetWindowDisplayAffinity`) + standalone C# fallback (`native/set-affinity.exe`)
