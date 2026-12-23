import Foundation
import Security

/// Per-endpoint beta credentials. Only Keychain persists the token. No web data store or logs.
enum BoardCredentials {
    static let queue = DispatchQueue(label: "SquawTimes.boardCredentials", qos: .userInitiated)

    static func accepts(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard host.utf8.count <= 253, parts.count == 4, parts[2] == "workers", parts[3] == "dev" else {
            return false
        }
        return parts.prefix(2).allSatisfy { label in
            (1...63).contains(label.utf8.count) && label.first != "-" && label.last != "-" &&
            label.utf8.allSatisfy { byte in
                (97...122).contains(byte) || (48...57).contains(byte) || byte == 45
            }
        }
    }

    private static func item(_ host: String) -> [String: Any] {
        let bundle = Bundle.main.bundleIdentifier ?? "SquawTimes"
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: bundle + ".private-board",
            kSecAttrAccount as String: host,
            kSecAttrSynchronizable as String: false
        ]
    }

    static func save(_ token: String, host: String) -> String {
        guard accepts(host), (1...4096).contains(token.utf8.count),
              token.utf8.allSatisfy({ (33...126).contains($0) }) else { return "" }
        let key = item(host)
        let fields: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(key as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            let newItem = key.merging(fields) { _, new in new }
            status = SecItemAdd(newItem as CFDictionary, nil)
        }
        return status == errSecSuccess ? token : ""
    }

    static func open(_ host: String) -> String {
        guard accepts(host) else { return "" }
        var key = item(host)
        key[kSecReturnData as String] = true
        key[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?
        guard SecItemCopyMatching(key as CFDictionary, &value) == errSecSuccess,
              let bytes = value as? Data else { return "" }
        // Tokens saved by earlier versions could only be read while unlocked. An
        // automatic day can start in a pocket.
        SecItemUpdate(item(host) as CFDictionary, [
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ] as CFDictionary)
        return String(data: bytes, encoding: .utf8) ?? ""
    }

    static func remove(_ host: String) {
        guard accepts(host) else { return }
        SecItemDelete(item(host) as CFDictionary)
    }
}
