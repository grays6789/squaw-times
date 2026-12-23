#!/bin/bash
# Verify a real phone archive layout and architecture without distribution credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/squaw-archive.XXXXXX")"
archive="$tmp/SquawTimes.xcarchive"
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
xcodebuild -project SquawTimes.xcodeproj -scheme SquawTimes -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" -derivedDataPath "$tmp/Derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO archive
app="$archive/Products/Applications/SquawTimes.app"
xcrun lipo "$app/SquawTimes" -verify_arch arm64
[[ "$(/usr/libexec/PlistBuddy -c 'Print :DTPlatformName' "$app/Info.plist")" == iphoneos ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print :UIBackgroundModes:0' "$app/Info.plist")" == location ]]
[[ -n "$(/usr/libexec/PlistBuddy -c 'Print :NSLocationAlwaysAndWhenInUseUsageDescription' "$app/Info.plist")" ]]
[[ -s "$app/Assets.car" && -s "$app/PrivacyInfo.xcprivacy" && -s "$archive/Info.plist" ]]
for resource in Web/*; do
  [[ -f "$resource" ]] && cmp "$resource" "$app/$resource"
done
echo "Verified unsigned arm64 iPhone archive, background location mode, app assets and map."
