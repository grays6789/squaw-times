import CryptoKit
import DeviceCheck
import Foundation

/// Joins the public community board without an invitation. Apple App Attest
/// proves to the server that this is the genuine app on a real iPhone. The
/// server returns a random install token, which is kept in the Keychain like
/// an invitation. Nothing about the person or their location is sent.
enum CommunityJoin {
    enum Failure: String, Error { case unsupported, unavailable, rejected }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config, delegate: GroupEndpoint(), delegateQueue: nil)
    }()

    /// Returns the saved token, or a new one from the server, or a failure reason.
    static func join(_ host: String) async -> Result<String, Failure> {
        guard BoardCredentials.accepts(host), let url = URL(string: "https://\(host)/api/join") else {
            return .failure(.rejected)
        }
        let saved = await withCheckedContinuation { done in
            BoardCredentials.queue.async { done.resume(returning: BoardCredentials.open(host)) }
        }
        if isToken(saved) { return .success(saved) }
        let service = DCAppAttestService.shared
        guard service.isSupported else { return .failure(.unsupported) }
        do {
            var ask = URLRequest(url: url)
            ask.httpMethod = "GET"
            let (challengeData, challengeResponse) = try await session.data(for: ask)
            guard (challengeResponse as? HTTPURLResponse)?.statusCode == 200,
                  let challenge = (try JSONSerialization.jsonObject(with: challengeData) as? [String: Any])?["challenge"] as? String,
                  challenge.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
                return .failure(.unavailable)
            }
            let keyId = try await service.generateKey()
            let hash = Data(SHA256.hash(data: Data(challenge.utf8)))
            let attestation = try await service.attestKey(keyId, clientDataHash: hash)
            var post = URLRequest(url: url)
            post.httpMethod = "POST"
            post.setValue("application/json", forHTTPHeaderField: "Content-Type")
            post.httpBody = try JSONSerialization.data(withJSONObject: [
                "challenge": challenge, "keyId": keyId, "attestation": attestation.base64EncodedString()
            ])
            let (data, response) = try await session.data(for: post)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200,
                  let token = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["token"] as? String,
                  isToken(token) else {
                return .failure(status == 401 || status == 409 || status == 429 ? .rejected : .unavailable)
            }
            let stored = await withCheckedContinuation { done in
                BoardCredentials.queue.async { done.resume(returning: BoardCredentials.save(token, host: host)) }
            }
            return stored == token ? .success(token) : .failure(.unavailable)
        } catch let error as DCError where error.code == .featureUnsupported {
            return .failure(.unsupported)
        } catch {
            return .failure(.unavailable)
        }
    }

    private static func isToken(_ value: String) -> Bool {
        value.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
    }
}
