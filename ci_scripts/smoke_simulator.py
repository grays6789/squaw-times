"""Exercise a disposable copy of the compiled app on a fresh iPhone Simulator."""

import json
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import time


def simctl(*args, timeout=120):
    return subprocess.run(
        ["xcrun", "simctl", *args], text=True, stdout=subprocess.PIPE,
        timeout=timeout, check=True
    ).stdout.strip()


def candidates(inventory):
    """Use an installed runtime's supported pairs, including hosts without devices."""
    runtimes = [
        r for r in inventory["runtimes"]
        if r.get("isAvailable", True)
        and r["identifier"].startswith("com.apple.CoreSimulator.SimRuntime.iOS-")
    ]
    types = {item["name"]: item["identifier"] for item in inventory["devicetypes"]}
    for runtime in sorted(runtimes, key=lambda r: (r["version"].startswith("18."), tuple(map(int, re.findall(r"\d+", r["version"])))), reverse=True):
        rid = runtime["identifier"]
        supported = {t["identifier"] for t in runtime.get("supportedDeviceTypes", [])}
        for device in inventory["devices"].get(rid, []):
            if device.get("isAvailable", True):
                supported.add(device.get("deviceTypeIdentifier") or types.get(device["name"], ""))
        phones = [t for t in supported if ".iPhone-" in t]
        # Prefer a current, standard-size iPhone over the Max, Plus and SE variants.
        for phone in sorted(phones, key=lambda t: (
            not bool(re.search(r"iPhone-\d+$", t)),
            -int((re.findall(r"iPhone-(\d+)", t) or ["0"])[0]), t
        )):
            yield phone, rid


def create_phone():
    inventory = json.loads(simctl("list", "--json"))
    for phone, runtime in candidates(inventory):
        print(f"Creating {phone} on {runtime}", flush=True)
        try:
            return simctl("create", "KT Times Smoke", phone, runtime)
        except subprocess.CalledProcessError:
            continue
    raise RuntimeError("No compatible iPhone simulator. Check xcrun simctl list runtimes.")


def prepare(source, temp):
    with (source / "Info.plist").open("rb") as stream:
        info = plistlib.load(stream)
    if info["DTPlatformName"] != "iphonesimulator":
        raise ValueError("Expected an iOS simulator build")
    app = Path(temp) / source.name
    shutil.copytree(source, app, symlinks=True)
    web = app / "Web"
    script = Path(__file__).resolve().parents[1] / "Tests" / "iphone-smoke.js"
    if (web / 'sample.js').exists() or (web / 'track.js').exists():
        raise ValueError('Test tracks must not ship in the app')
    shutil.copy2(script, web / script.name)
    entry = web / "index.html"
    html = entry.read_text()
    boot = '<script src="boot.js"></script>'
    if html.count(boot) != 1:
        raise ValueError("Cannot find the app's boot.js entry point")
    entry.write_text(html.replace(boot, f'<script src="{script.name}"></script>{boot}'))
    # Local ad hoc signature for arm64 Simulator. No team, signing identity or profile.
    subprocess.run(["codesign", "--force", "--sign", "-", "--timestamp=none", str(app)], check=True)
    return app, info["CFBundleIdentifier"]


def check_report(container):
    # The existing Swift export bridge writes the report atomically before opening Share.
    end = time.monotonic() + 120
    while time.monotonic() < end:
        for result in container.glob("tmp/SharedTracks/*/ui-smoke.json"):
            report = json.loads(result.read_text())
            print(json.dumps(report, indent=2), flush=True)
            if report.get("ok") is not True or report.get("steps", [])[-1:] != ["Back to Lifts"]:
                raise RuntimeError("iPhone UI checks failed. See the WebKit report above.")
            return
        time.sleep(0.5)
    raise TimeoutError("No WebKit report after 120 s. Check app launch, navigation and the Swift bridge.")


def run(source):
    with tempfile.TemporaryDirectory(prefix="squaw-smoke-") as temp:
        app, bundle = prepare(source, temp)
        udid = create_phone()
        try:
            print(f"Booting {udid}", flush=True)
            print(simctl("bootstatus", udid, "-b", timeout=310)[-500:], flush=True)
            print("Installing the test build", flush=True)
            # A cold CI simulator can take over a minute to unlock its app database.
            try:
                simctl("install", udid, str(app), timeout=195)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                # The device may have finished the install after the client timed out.
                try:
                    simctl("get_app_container", udid, bundle, "app", timeout=25)
                except subprocess.SubprocessError:
                    simctl("install", udid, str(app), timeout=135)
            print("Launching the test build", flush=True)
            # SpringBoard on a cold simulator can still be migrating data, so
            # the first launch request can stall. Ask once more before failing.
            try:
                print(simctl("launch", udid, bundle, timeout=180), flush=True)
            except subprocess.TimeoutExpired:
                print("Launch request timed out, asking again", flush=True)
                print(simctl("launch", udid, bundle, timeout=150), flush=True)
            container = Path(simctl("get_app_container", udid, bundle, "data"))
            check_report(container)
        except Exception as exc:
            if isinstance(exc, subprocess.TimeoutExpired) and exc.stdout:
                print(exc.stdout[-1000:], flush=True)
            try:
                print(simctl("spawn", udid, "log", "show", "--style", "compact", "--last", "90s",
                             "--predicate", 'process IN {"SquawTimes", "installd", "installcoordinationd", "SpringBoard"}', timeout=15)[-3000:])
            except subprocess.SubprocessError:
                pass
            raise
        finally:
            for command in ["shutdown", "delete"]:
                try:
                    simctl(command, udid, timeout=25)
                except subprocess.SubprocessError as error:
                    print(f"Simulator cleanup: {error}", file=sys.stderr)


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
