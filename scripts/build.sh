#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
name="AI Work Hub Local"
mkdir -p dist
temp=$(mktemp -d "$PWD/dist/build.XXXXXX")
bundle="$temp/$name.app"
ditto node_modules/electron/dist/Electron.app "$bundle"
base="$bundle/Contents"
plist="$base/Info.plist"
for key in CFBundleName CFBundleDisplayName CFBundleExecutable; do plutil -replace "$key" -string "$name" "$plist"; done
mv "$base/MacOS/Electron" "$base/MacOS/$name"
plutil -replace CFBundleIdentifier -string jp.logicraft.aiworkhub.local "$plist"
for key in CFBundleShortVersionString CFBundleVersion; do plutil -replace "$key" -string "$(node -p "require('./package.json').version")" "$plist"; done
plutil -remove ElectronAsarIntegrity "$plist" || true
rm -f "$base/Resources/default_app.asar"
app="$base/Resources/app"
mkdir -p "$app"
cp -R src package.json package-lock.json "$app/"
npm ci --prefix "$app" --offline --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund
cp node_modules/electron/dist/{LICENSE,LICENSES.chromium.html} "$base/Resources/"
mkdir "$temp/Hub.iconset"
DEVELOPER_DIR=/Library/Developer/CommandLineTools swift scripts/icon.swift "$temp/Hub.iconset"
iconutil -c icns "$temp/Hub.iconset" -o "$base/Resources/electron.icns"
codesign --force --deep --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
if [[ -e "dist/$name.app" ]]; then mv "dist/$name.app" "$temp/previous.app"; fi
mv "$bundle" dist/
echo "$PWD/dist/$name.app"
