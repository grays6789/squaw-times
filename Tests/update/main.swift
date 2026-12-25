import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String) {
    if !ok { failures += 1; print("FAILED: " + what) }
}

let bundle = "design.tigertail.kttimes"
func listing(_ version: String, id: Int = StoreListing.appID, bundle name: String = bundle) -> StoreListing? {
    let reply = """
    {"resultCount":1,"results":[{"trackId":\(id),"bundleId":"\(name)","version":"\(version)","minimumOsVersion":"16.0","trackName":"KT Times"}]}
    """
    return StoreListing(reply: Data(reply.utf8), bundle: bundle)
}

check(listing("1.4")!.updates(installed: "1.3", system: "18.2"), "an older version is offered the update")
check(!listing("1.3")!.updates(installed: "1.3", system: "18.2"), "the live version is left alone")
check(!listing("1.3.0")!.updates(installed: "1.3", system: "18.2"), "1.3 and 1.3.0 are the same version")
check(!listing("1.2")!.updates(installed: "1.3", system: "18.2"), "a TestFlight build ahead of the store is left alone")
check(listing("1.10")!.updates(installed: "1.9", system: "18.2"), "1.10 is newer than 1.9")
check(listing("2.0")!.updates(installed: "1.10.4", system: "16.0"), "2.0 is newer than 1.10.4")
check(!listing("1.4")!.updates(installed: "1.3", system: "15.8.3"), "an iPhone that can't install it is left alone")
check(listing("1.4", id: 1) == nil, "another app's id is refused")
check(listing("1.4", bundle: "com.example.other") == nil, "another app's bundle is refused")
check(listing("beta") == nil, "an unreadable version is refused")
check(StoreListing(reply: Data(#"{"resultCount":0,"results":[]}"#.utf8), bundle: bundle) == nil, "no listing means no prompt")
check(StoreListing(reply: Data("<html>".utf8), bundle: bundle) == nil, "a bad reply means no prompt")

if failures > 0 { exit(1) }
print("Update prompt rules pass.")
