import Foundation
import Testing

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

@testable import HealthCore

@Suite("The server's address and who is signed in")
struct AccessTests {
  let server = Server(typed: "sante.exemple.fr")!

  @Test("an address as it is typed or pasted", arguments: [
    ("sante.exemple.fr", "https://sante.exemple.fr"),
    ("  Sante.Exemple.FR/ \n", "https://sante.exemple.fr"),
    ("https://sante.exemple.fr:443/semaine?jour=2026-12-26#soir", "https://sante.exemple.fr"),
    ("HTTPS://moi@sante.exemple.fr:8443", "https://sante.exemple.fr:8443"),
    ("192.168.1.20:8443", "https://192.168.1.20:8443"),
    ("http://localhost:3399/login", "http://localhost:3399"),
    ("http://localhost:80", "http://localhost"),
  ])
  func typed(_ address: String, _ origin: String) {
    #expect(Server(typed: address)?.origin.absoluteString == origin)
  }

  @Test("what is no address, or not a safe one", arguments: [
    "", "   ", "sante", "sante exemple.fr", "http://sante.exemple.fr", "ftp://sante.exemple.fr", "https://", "://", "https:///login",
  ])
  func refused(_ address: String) {
    #expect(Server(typed: address) == nil)
  }

  @Test("its own pages, and nobody else's")
  func holds() throws {
    let own = ["https://sante.exemple.fr/", "https://SANTE.exemple.fr:443/repas"]
    let others = [
      "http://sante.exemple.fr/", "https://sante.exemple.fr:8443/", "https://exemple.fr/", "https://sante.exemple.fr.voleur.net/",
      "mailto:moi@sante.exemple.fr", "about:blank",
    ]
    for address in own { #expect(server.holds(try #require(URL(string: address))), "\(address)") }
    for address in others { #expect(!server.holds(try #require(URL(string: address))), "\(address)") }
    #expect(server.at("/api/morning").absoluteString == "https://sante.exemple.fr/api/morning")
    #expect(server.at("/").absoluteString == "https://sante.exemple.fr/")
  }

  private func cookie(_ value: String, name: String = "health_web", domain: String = "sante.exemple.fr") throws -> HTTPCookie {
    try #require(HTTPCookie(properties: [.name: name, .value: value, .domain: domain, .path: "/"]))
  }

  @Test("a page says who is signed in")
  func page() throws {
    let cookies = [try cookie("x", name: "other"), try cookie("theirs", domain: "voleur.net"), try cookie("mine")]
    let mine = Access.signedIn(Session(server: server, value: "mine"))
    #expect(Access(server, page: server.at("/semaine"), cookies: cookies) == mine)
    #expect(Access(server, page: nil, cookies: cookies) == mine)
    // A consent page, on another site, is no sign-out
    #expect(Access(server, page: URL(string: "https://account.withings.com/login"), cookies: cookies) == mine)
    #expect(Access(server, page: server.at("/login"), cookies: cookies) == .signedOut(server))
    #expect(Access(server, page: server.at("/setup"), cookies: cookies) == .signedOut(server))
    #expect(Access(server, page: server.at("/"), cookies: Array(cookies.prefix(2))) == .signedOut(server))
  }

  @Test("the cookie a web view is given is the site's own")
  func given() throws {
    let access = Access.signedIn(Session(server: server, value: "mine"))
    let cookie = try #require(access.session?.cookie)
    #expect(cookie.isSecure)
    #expect(cookie.path == "/")
    #expect(Access(server, page: nil, cookies: [cookie]) == access)
    // The server's own end, which keeps it past WebKit's own processes
    let dated = try #require(Session(server: server, value: "1801000000000.3f9a").cookie)
    #expect(dated.expiresDate == Date(timeIntervalSince1970: 1_801_000_000))
    #expect(dated.isSessionOnly == false)
    let local = try #require(Server(typed: "http://localhost:3399"))
    #expect(try #require(Session(server: local, value: "mine").cookie).isSecure == false)
    #expect(Access.signedOut(server).session == nil)
    #expect(Access.signedOut(server).server == server)
  }

  @Test("what is kept is read back", arguments: [
    Access.signedOut(Server(typed: "sante.exemple.fr")!),
    Access.signedIn(Session(server: Server(typed: "http://localhost:3399")!, value: "a.b")),
  ])
  func kept(_ access: Access) throws {
    #expect(try JSONDecoder().decode(Access.self, from: JSONEncoder().encode(access)) == access)
  }
}
