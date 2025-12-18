$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = "$scriptDir\.."
$targetDir = "$projectRoot\src-tauri\bin"

New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

$arch = (Get-WmiObject Win32_Processor).Architecture
# 9 = x64, 0 = x86, 12 = ARM64
if ($arch -eq 9) {
    Write-Host "Detected x64 Architecture"
    $ffmpegUrl = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
    $tauriTarget = "x86_64-pc-windows-msvc"
} else {
    Write-Error "Unsupported architecture: $arch. Please download ffmpeg manually."
}

$zipPath = "$targetDir\ffmpeg.zip"

Write-Host "Downloading ffmpeg from $ffmpegUrl..."
Invoke-WebRequest -Uri $ffmpegUrl -OutFile $zipPath

Write-Host "Extracting..."
Expand-Archive -Path $zipPath -DestinationPath "$targetDir\ffmpeg_temp" -Force

# Find ffmpeg.exe in the extracted folder (it's usually in a subfolder like ffmpeg-6.0-essentials_build/bin)
$ffmpegBinary = Get-ChildItem -Path "$targetDir\ffmpeg_temp" -Filter "ffmpeg.exe" -Recurse | Select-Object -First 1

if ($ffmpegBinary) {
    $dest = "$targetDir\ffmpeg-$tauriTarget.exe"
    Move-Item -Path $ffmpegBinary.FullName -Destination $dest -Force
    Write-Host "Setup complete: $dest"
} else {
    Write-Error "Could not find ffmpeg.exe in extracted archive."
}

# Cleanup
Remove-Item -Path "$targetDir\ffmpeg_temp" -Recurse -Force
Remove-Item -Path $zipPath -Force
