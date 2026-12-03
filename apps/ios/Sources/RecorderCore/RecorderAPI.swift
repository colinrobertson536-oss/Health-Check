import Foundation

public struct RecorderAccount: Codable, Sendable {
    public let origin: URL
    public let userId: String
    public let email: String
    fileprivate let sessionCookie: String

    public var ownerKey: String { "\(origin.absoluteString)\n\(userId)" }
}

public enum RecorderAPIError: LocalizedError {
    case invalidOrigin
    case unauthorized
    case badResponse
    case serverError(Int)

    public var errorDescription: String? {
        switch self {
        case .invalidOrigin:
            return "Enter the HTTPS address of your Health Check site."
        case .unauthorized:
            return "Sign in with your Health Check email and password."
        case .badResponse:
            return "Health Check returned an unexpected response."
        case .serverError(let status):
            return "Health Check returned HTTP \(status)."
        }
    }
}

private final class RejectRedirects: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

public final class RecorderAPI: Sendable {
    private let session: URLSession

    public init() {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.timeoutIntervalForRequest = 20
        session = URLSession(configuration: config, delegate: RejectRedirects(), delegateQueue: nil)
    }

    public static func origin(from address: String) throws -> URL {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        let address = trimmed.contains("://") ? trimmed : "https://" + trimmed
        guard var components = URLComponents(string: address),
              let host = components.host?.lowercased(), !host.isEmpty,
              let scheme = components.scheme?.lowercased(),
              components.user == nil, components.password == nil,
              components.query == nil, components.fragment == nil,
              components.path.isEmpty || components.path == "/" else {
            throw RecorderAPIError.invalidOrigin
        }
        let loopback = ["localhost", "127.0.0.1", "::1", "[::1]"].contains(host)
        guard scheme == "https" || (scheme == "http" && loopback) else {
            throw RecorderAPIError.invalidOrigin
        }
        components.scheme = scheme
        components.host = host
        components.path = ""
        if (scheme == "https" && components.port == 443) || (scheme == "http" && components.port == 80) {
            components.port = nil
        }
        guard let url = components.url else { throw RecorderAPIError.invalidOrigin }
        return url
    }

    public func signIn(origin: URL, email: String, password: String) async throws -> RecorderAccount {
        struct SignInResponse: Decodable {
            struct User: Decodable { let id: String; let email: String }
            let user: User
        }

        let body = try JSONEncoder().encode(["email": email, "password": password])
        let (data, response) = try await post(path: "api/auth/sign-in/email", origin: origin, body: body)
        guard let header = response.value(forHTTPHeaderField: "Set-Cookie"),
              let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: origin)
                .first(where: { $0.name == "__Secure-better-auth.session_token" ||
                               $0.name == "better-auth.session_token" }),
              let user = try? JSONDecoder().decode(SignInResponse.self, from: data).user else {
            throw RecorderAPIError.badResponse
        }
        return RecorderAccount(origin: origin, userId: user.id, email: user.email,
                               sessionCookie: "\(cookie.name)=\(cookie.value)")
    }

    public func upload(_ samples: [HeartRateSample], account: RecorderAccount) async throws {
        struct Batch: Encodable { let samples: [HeartRateSample] }
        struct Acknowledgement: Decodable { let received: Int }

        let body = try JSONEncoder().encode(Batch(samples: samples))
        let (data, _) = try await post(path: "api/heart-rate/samples", origin: account.origin,
                                       body: body, cookie: account.sessionCookie)
        let acknowledgement = try? JSONDecoder().decode(Acknowledgement.self, from: data)
        guard acknowledgement?.received == samples.count else { throw RecorderAPIError.badResponse }
    }

    private func post(path: String, origin: URL, body: Data, cookie: String? = nil)
        async throws -> (Data, HTTPURLResponse) {
        var request = URLRequest(url: origin.appendingPathComponent(path))
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(origin.absoluteString, forHTTPHeaderField: "Origin")
        if let cookie { request.setValue(cookie, forHTTPHeaderField: "Cookie") }

        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse else { throw RecorderAPIError.badResponse }
        if response.statusCode == 401 { throw RecorderAPIError.unauthorized }
        guard (200..<300).contains(response.statusCode) else {
            throw RecorderAPIError.serverError(response.statusCode)
        }
        return (data, response)
    }
}
