#!/bin/bash
# Check when the App Store update sheet may appear. Needs swiftc only.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
swiftc -o "$out/update" SquawTimes/StoreListing.swift Tests/update/main.swift
"$out/update"
