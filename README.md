# WhisperGUI

A standalone, local-first, privacy-focused speech-to-text application powered by **OpenAI Whisper** and built with **Tauri** + **Rust**.

![App Screenshot](static/icon_square.png)

## Features

- 🚀 **Standalone**: No Python, Pip, or complex environment setup required. Works out of the box.
- 🔒 **Privacy-First**: Runs 100% offline. Audio never leaves your device.
- ⚡ **High Performance**: 
  - **macOS**: Accelerated by **CoreML** & Metal (Apple Silicon optimized).
  - **Windows**: Native Rust execution.
- 🛠 **Architecture**:
  - **Backend**: Rust (`whisper-rs` binding for `whisper.cpp`).
  - **Frontend**: Vanilla HTML/JS/CSS (lightweight & fast).
  - **Media Processing**: Bundled `ffmpeg` static binary.

## Prerequisites

- **Rust**: [Install Rust](https://www.rust-lang.org/tools/install)
- **Tauri CLI**: `cargo install tauri-cli`

## Setup

Before running the app, you must download the `ffmpeg` sidecar (helper binary).

**macOS:**
```bash
chmod +x scripts/setup_sidecars.sh
./scripts/setup_sidecars.sh
```

**Windows:**
```powershell
powershell .\scripts\setup_sidecars.ps1
```

## Development

Run the app in development mode:

```bash
cargo tauri dev
```

## Building

Build a release bundle (DMG for macOS, Installer for Windows):

```bash
cargo tauri build
```

The output will be in `src-tauri/target/release/bundle/`.

## License

Apache License Version 2.0
