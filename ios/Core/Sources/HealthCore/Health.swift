import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

public typealias Send = @Sendable (URLRequest) async throws -> (Data, URLResponse)

/// Why the server gave nothing
public enum Refusal: Error, Equatable, Sendable {
  case signedOut
  case unreachable
  /// That part of Health is turned off (src/api/rest.ts)
  case off
  /// The server's own sentence
  case said(String)

  public var words: String {
    switch self {
    case .signedOut: "Ouvre Health et connecte-toi."
    case .unreachable: "Health ne répond pas."
    case .off: "Cette partie de Health est éteinte."
    case .said(let words): words
    }
  }
}

/// The server, as this phone talks to it. Every effect goes through `send`.
public struct Health: Sendable {
  private let session: Session
  private let send: Send

  public init(_ session: Session, send: @escaping Send = overNetwork) {
    self.session = session
    self.send = send
  }

  /// Whether Health answers at an address
  public static func answers(_ server: Server, send: Send = overNetwork) async -> Bool {
    guard let (said, response) = try? await send(asking(server.at("/healthz"))) else { return false }
    return (response as? HTTPURLResponse)?.statusCode == 200 && said == Data("ok\n".utf8)
  }

  /// The day, what is to remember and the races, a part that is off left out. And Paris's weather, the
  /// last visit's when it does not come
  public func visit(at now: Date, after last: Visit? = nil) async throws(Refusal) -> Visit {
    async let morning: Result<Morning?, Refusal> = part("/api/morning")
    async let memory: Result<Memory?, Refusal> = part("/api/memory")
    async let races: Result<Races?, Refusal> = part("/api/races")
    async let weather = forecast()
    return Visit(
      at: now,
      morning: try await morning.get(),
      things: try await memory.get()?.open ?? [],
      races: try await races.get()?.races.compactMap(\.whole) ?? [],
      weather: await weather ?? last?.weather
    )
  }

  /// Something to remember, in one's own words: what the server understood of it
  public func remember(_ text: String) async throws(Refusal) -> [Thing] {
    let answer: Kept = try await ask(post(session, "/api/memory", ["text": text]))
    return answer.kept
  }

  public func tick(_ thing: Thing.ID) async throws(Refusal) {
    _ = try await said(post(session, "/api/memory/\(thing)", ["done": true]))
  }

  /// The site's usual coffee, now
  public func coffee() async throws(Refusal) -> Coffee {
    try await ask(post(session, "/api/caffeine", ["kind": "double_long"]))
  }

  /// Another service's, which is told nothing of the session. The day does not wait long for it
  private func forecast() async -> Forecast? {
    guard let (said, _) = try? await send(asking(Forecast.paris, within: 5)) else { return nil }
    return try? JSONDecoder().decode(Forecast.self, from: said)
  }

  /// One part of the day, nothing when it is off
  private func part<Part: Decodable & Sendable>(_ path: String) async -> Result<Part?, Refusal> {
    do throws(Refusal) {
      return .success(try await ask(get(session, path)))
    } catch {
      return error == .off ? .success(nil) : .failure(error)
    }
  }

  private func ask<Answer: Decodable>(_ request: URLRequest) async throws(Refusal) -> Answer {
    let said = try await said(request)
    guard let answer = try? JSONDecoder().decode(Answer.self, from: said) else { throw .unreachable }
    return answer
  }

  private func said(_ request: URLRequest) async throws(Refusal) -> Data {
    guard let (data, response) = try? await send(request) else { throw .unreachable }
    return try body(data, response)
  }
}

/// A request with the session's cookie, put there by hand: no cookie jar
func get(_ session: Session, _ path: String) -> URLRequest {
  var request = asking(session.server.at(path))
  request.setValue("\(Session.name)=\(session.value)", forHTTPHeaderField: "Cookie")
  return request
}

func post(_ session: Session, _ path: String, _ body: some Encodable) -> URLRequest {
  var request = get(session, path)
  request.httpMethod = "POST"
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  request.httpBody = try? JSONEncoder().encode(body)
  return request
}

/// What an answer holds, or why it holds nothing
func body(_ data: Data, _ response: URLResponse) throws(Refusal) -> Data {
  switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
  case 200..<300: return data
  case 401: throw .signedOut
  case 404: throw .off
  case 400:
    guard let refused = try? JSONDecoder().decode(Refused.self, from: data) else { throw .unreachable }
    throw .said(refused.message)
  default: throw .unreachable
  }
}

private struct Refused: Decodable { let message: String }

private func asking(_ url: URL, within seconds: TimeInterval = 15) -> URLRequest {
  var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
  request.httpShouldHandleCookies = false
  return request
}

/// The network. A redirection is not followed: the session goes to its own server and nowhere else.
public let overNetwork: Send = { try await network.data(for: $0) }

private let network = URLSession(configuration: .ephemeral, delegate: Straight(), delegateQueue: nil)

private final class Straight: NSObject, URLSessionTaskDelegate, Sendable {
  func urlSession(
    _: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest _: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) { completionHandler(nil) }
}
