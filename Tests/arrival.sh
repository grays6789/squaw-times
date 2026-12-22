#!/bin/bash
# Check the automatic start and stop rules against the bundled map. Needs swiftc only.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
swiftc -o "$out/arrival" SquawTimes/Arrival.swift Tests/arrival/main.swift
"$out/arrival" Web/mountain.json
