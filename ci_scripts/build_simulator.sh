#!/bin/bash
# Local or GitHub-hosted macOS build. Never signs, archives for distribution, or uploads.
set -euo pipefail
cd "$(dirname "$0")/.."

xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
derived="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/squaw-simulator.XXXXXX")"
# GitHub retries get a different simulator build identifier. Xcode Cloud has its own counter.
version="${GITHUB_RUN_NUMBER:-1}.${GITHUB_RUN_ATTEMPT:-1}"

xcodebuild -project SquawTimes.xcodeproj \
    -scheme SquawTimes \
    -configuration Release \
    -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$derived" \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    CURRENT_PROJECT_VERSION="$version" \
    build

app="$derived/Build/Products/Release-iphonesimulator/SquawTimes.app"
[[ -x "$app/SquawTimes" && -s "$app/Assets.car" && -s "$app/PrivacyInfo.xcprivacy" ]] || {
    echo 'error: Incomplete simulator app bundle.' >&2
    exit 1
}
actual=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist")
if [[ "$actual" != "$version" ]]; then
    echo "error: Expected build $version, found $actual." >&2
    exit 1
fi
for file in Web/*; do
    [[ -f "$file" ]] || continue
    cmp "$file" "$app/$file"
done
echo "Verified the simulator executable, version, privacy manifest, and bundled offline map."
echo "Simulator app at $app"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    printf 'app=%s\n' "$app" >> "$GITHUB_OUTPUT"
fi
