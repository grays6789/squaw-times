#!/bin/bash
# Xcode Cloud calls this script before building. It needs only the checkout and Apple tools.
set -euo pipefail

cd "$(dirname "$0")/.."

require_file() {
    if [[ ! -s "$1" ]]; then
        echo "error: Missing or empty file $1" >&2
        exit 1
    fi
}

for resource in index.html style.css boot.js data.js engine.js hours.js board.js icecoast.js feeds.js operations.js activity.js beta.js lifts.js map.js record.js \
    events.js welcome.js app.js icons.js day-preview.js day.js panels.js mountain.json terrain.jpg \
    base.woff bold.woff display.woff logo.woff mono.woff logo.svg; do
    require_file "Web/$resource"
done

if [[ -e Web/sample.js || -e Web/track.js || -e Web/Example.gpx ]]; then
    echo "error: Test tracks must stay outside the app bundle." >&2
    exit 1
fi

# A Git LFS pointer or a truncated upload must not become the distributed offline map.
if (( $(wc -c < Web/terrain.jpg) < 100000 || $(wc -c < Web/mountain.json) < 10000 )); then
    echo "error: Check the terrain image and mountain geometry in this checkout." >&2
    exit 1
fi

require_file SquawTimes.xcodeproj/xcshareddata/xcschemes/SquawTimes.xcscheme
require_file SquawTimes/Assets.xcassets/AppIcon.appiconset/AppIcon.png
require_file SquawTimes/Info.plist
require_file SquawTimes/Arrival.swift
require_file SquawTimes/PrivacyInfo.xcprivacy

if [[ "$(uname -s)" == "Darwin" ]]; then
    /usr/bin/plutil -lint SquawTimes/Info.plist SquawTimes/PrivacyInfo.xcprivacy
    /usr/bin/python3 -m json.tool SquawTimes/Assets.xcassets/AppIcon.appiconset/Contents.json >/dev/null
    /usr/bin/xmllint --noout SquawTimes.xcodeproj/xcshareddata/xcschemes/SquawTimes.xcscheme
    version_key=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' SquawTimes/Info.plist)
    if [[ "$version_key" != '$(CURRENT_PROJECT_VERSION)' ]]; then
        echo 'error: CFBundleVersion must use the CURRENT_PROJECT_VERSION build setting.' >&2
        exit 1
    fi
fi

# Cloud assigns, increments and applies its own number when exporting to TestFlight.
# Keep local files unchanged so concurrent workflows cannot race or dirty the checkout.
if [[ -n "${CI_BUILD_NUMBER:-}" ]]; then
    echo "Xcode Cloud build $CI_BUILD_NUMBER"
fi
echo "Bundled resources and project files are present."
