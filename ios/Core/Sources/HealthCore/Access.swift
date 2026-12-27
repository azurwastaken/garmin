import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// One's own server: https, or http on this machine alone
public struct Server: Codable, Hashable, Sendable {
  public let origin: URL

  /// An address as one types or pastes it: « sante.exemple.fr », or a page's whole address
  public init?(typed: String) {
    let address = typed.trimmingCharacters(in: .whitespacesAndNewlines)
    self.init(URLComponents(string: address.contains("://") ? address : "https://\(address)", encodingInvalidCharacters: false))
  }

  /// The origin of an address, always written the same way
  private init?(_ address: URLComponents?) {
    guard let scheme = address?.scheme?.lowercased(), let host = address?.host?.lowercased() else { return nil }
    let local = host == "localhost"
    guard local || host.contains("."), scheme == "https" || (scheme == "http" && local) else { return nil }
    var parts = URLComponents()
    parts.scheme = scheme
    parts.host = host
    parts.port = address?.port == (scheme == "https" ? 443 : 80) ? nil : address?.port
    guard let origin = parts.url else { return nil }
    self.origin = origin
  }

  /// Whether an address is on this server
  public func holds(_ url: URL) -> Bool {
    Server(URLComponents(url: url, resolvingAgainstBaseURL: true)) == self
  }

  public func at(_ path: String) -> URL {
    origin.appending(path: path)
  }
}

/// The site's cookie, and the only server it may be sent to
public struct Session: Codable, Hashable, Sendable {
  /// The cookie's name (src/auth.ts)
  public static let name = "health_web"

  public let server: Server
  let value: String

  /// The cookie as the site sets it, for a web view
  public var cookie: HTTPCookie? {
    guard let host = server.origin.host() else { return nil }
    var parts: [HTTPCookiePropertyKey: Any] = [
      .name: Session.name, .value: value, .domain: host, .path: "/",
      HTTPCookiePropertyKey("HttpOnly"): "TRUE", HTTPCookiePropertyKey("SameSite"): "lax",
    ]
    // Its presence alone means secure, whatever its value
    if server.origin.scheme == "https" { parts[.secure] = "TRUE" }
    // Its end, the server's own (« <expiry ms>.<HMAC> », src/auth.ts): without one, WebKit loses it
    // each time iOS stops its network process
    if let end = Double(value.prefix { $0 != "." }) { parts[.expires] = Date(timeIntervalSince1970: end / 1000) }
    return HTTPCookie(properties: parts)
  }
}

/// Who is signed in on this phone
public enum Access: Codable, Hashable, Sendable {
  case signedOut(Server)
  case signedIn(Session)

  /// What a page that has just loaded says: signed in with the server's own cookie, unless the page
  /// is this server's login. Another host's `/login`, a consent page, says nothing.
  public init(_ server: Server, page: URL?, cookies: [HTTPCookie]) {
    let asks = page.map { server.holds($0) && ["/login", "/setup"].contains($0.path()) } ?? false
    let own = cookies.first { $0.name == Session.name && $0.domain == server.origin.host() }
    if let own, !asks {
      self = .signedIn(Session(server: server, value: own.value))
    } else {
      self = .signedOut(server)
    }
  }

  public var server: Server {
    switch self {
    case .signedOut(let server): server
    case .signedIn(let session): session.server
    }
  }

  public var session: Session? {
    guard case .signedIn(let session) = self else { return nil }
    return session
  }
}
