#!/bin/bash

# Directory where the script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$SCRIPT_DIR/.."
TARGET_DIR="$PROJECT_ROOT/src-tauri/bin"

mkdir -p "$TARGET_DIR"

# Detect Architecture
ARCH=$(uname -m)
if [ "$ARCH" == "arm64" ]; then
    TAURI_TARGET="aarch64-apple-darwin"
    FFMPEG_URL="https://evermeet.cx/ffmpeg/ffmpeg-7.1.zip" # macOS universal or arm64
    # Actually evermeet is typically dmg or zip.
    # easy way: use ffbinaries or similar static builds.
    # distinct builds for sidecar:
    # We'll use a known static build for mac arm64.
    # Let's use `ffmpeg-static` or `ffbinaries` or similar sources.
    # https://github.com/eugeneware/ffmpeg-static/releases usually has them.
    # But for macOS specifically, https://evermeet.cx/ffmpeg/ is the standard recommended.
    # It is usually a zip containing the binary.
    echo "Detected ARM64 (Apple Silicon)"
else
    TAURI_TARGET="x86_64-apple-darwin"
    FFMPEG_URL="https://evermeet.cx/ffmpeg/ffmpeg-7.1.zip"
    echo "Detected x86_64 (Intel)"
fi

echo "Downloading ffmpeg from $FFMPEG_URL..."
curl -L -o "$TARGET_DIR/ffmpeg.zip" "$FFMPEG_URL"

echo "Extracting..."
unzip -o "$TARGET_DIR/ffmpeg.zip" -d "$TARGET_DIR"

# The zip from evermeet contains 'ffmpeg' binary directly or in folder?
# Usually directly.
if [ -f "$TARGET_DIR/ffmpeg" ]; then
    echo "Found ffmpeg binary."
    mv "$TARGET_DIR/ffmpeg" "$TARGET_DIR/ffmpeg-$TAURI_TARGET"
    chmod +x "$TARGET_DIR/ffmpeg-$TAURI_TARGET"
    echo "Setup complete: $TARGET_DIR/ffmpeg-$TAURI_TARGET"
else
    echo "Error: ffmpeg binary not found after extraction."
    ls -R "$TARGET_DIR"
fi

rm "$TARGET_DIR/ffmpeg.zip"
