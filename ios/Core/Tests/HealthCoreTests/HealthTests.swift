import Foundation
import Testing

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

@testable import HealthCore

/// The server's own answers, written by src/api/iphone.test.ts, and Open-Meteo's
func answer(_ name: String) throws -> Data {
  try Data(contentsOf: #require(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Answers")))
}

@Suite("Asking the server")
struct HealthTests {
  let server = Server(typed: "sante.exemple.fr")!
  var session: Session { Session(server: server, value: "mine") }
  let now = Date(timeIntervalSince1970: 1_798_267_500)

  /// A network that gives each path its status and its answer, 404 to the rest
  private func network(_ answers: [String: (Int, Data)]) -> Send {
    { request in
      let url = try #require(request.url)
      let (status, data) = answers[url.path()] ?? (404, Data())
      return (data, try #require(HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)))
    }
  }

  @Test("reads the day in the server's own words")
  func visit() async throws {
    let health = Health(session, send: network([
      "/api/morning": (200, try answer("morning")), "/api/memory": (200, try answer("memory")), "/api/races": (200, try answer("races")),
    ]))
    let visit = try await health.visit(at: now)
    let morning = try #require(visit.morning)
    #expect(morning.day == "2026-12-26")
    #expect(morning.sleep.tonight != nil)
    #expect(morning.sleep.wake == "06:20")
    #expect(morning.today.sessions.map(\.done) == [false])
    #expect(morning.pains.map(\.latest) == [3])
    #expect(morning.status == nil)
    #expect(visit.things.map(\.text) == [
      "Rappeler le garage vendredi", "Sortir le poulet samedi 19h", "Dentiste jeudi 14h", "Le double des clés est chez la voisine",
    ])
    #expect(visit.things.map(\.due) == [
      Due(day: "2026-12-25", clock: nil), Due(day: "2026-12-26", clock: "19:00"), Due(day: "2026-12-31", clock: "14:00"), nil,
    ])
    // The broken one is left out
    #expect(visit.races.map(\.name) == ["Trail du Test", "Marathon des Brumes"])
    #expect(try JSONDecoder().decode(Visit.self, from: JSONEncoder().encode(visit)) == visit)
    #expect(visit.without(visit.things[1].id).things.count == 3)
  }

  @Test("a morning with too few nights has no bedtime")
  func noNight() throws {
    let morning = try JSONDecoder().decode(Morning.self, from: answer("morning-no-night"))
    #expect(morning.sleep.tonight == nil)
    #expect(morning.sleep.wake == nil)
    #expect(morning.status == Status(kind: "injured"))
  }

  @Test("a part that is off is left out, and a refusal says why")
  func parts() async throws {
    let memory = ["/api/memory": (200, try answer("memory"))]
    let alone = try await Health(session, send: network(memory)).visit(at: now)
    #expect(alone.morning == nil)
    #expect(alone.races.isEmpty)
    #expect(alone.things.count == 4)
    for (status, refusal) in [(401, Refusal.signedOut), (500, .unreachable), (502, .unreachable), (302, .unreachable)] {
      let health = Health(session, send: network(memory.merging(["/api/races": (status, Data())]) { $1 }))
      await #expect(throws: refusal) { try await health.visit(at: now) }
    }
    let garbled = Health(session, send: network(["/api/morning": (200, Data("<html>".utf8))]))
    await #expect(throws: Refusal.unreachable) { try await garbled.visit(at: now) }
    let cut = Health(session) { _ in throw URLError(.notConnectedToInternet) }
    await #expect(throws: Refusal.unreachable) { try await cut.visit(at: now) }
  }

  @Test("keeps something, ticks it and logs a coffee")
  func writes() async throws {
    let id = "2026-12-24T08:00:00.000Z"
    let health = Health(session, send: network([
      "/api/memory": (200, try answer("kept")), "/api/memory/\(id)": (400, try answer("refused")), "/api/caffeine": (200, try answer("coffee")),
    ]))
    #expect(try await health.remember("Rappeler le garage vendredi").count == 5)
    #expect(try await health.coffee() == Coffee(mg: 150))
    await #expect(throws: Refusal.said("Cette chose n’est plus dans ta mémoire.")) { try await health.tick(id) }
    let off = Health(session, send: network([:]))
    await #expect(throws: Refusal.off) { try await off.coffee() }
  }

  @Test("a request carries the session to its own server, and no cookie jar")
  func requests() throws {
    let request = post(session, "/api/memory", ["text": "Dentiste"])
    #expect(request.url?.absoluteString == "https://sante.exemple.fr/api/memory")
    #expect(request.httpMethod == "POST")
    #expect(request.value(forHTTPHeaderField: "Cookie") == "health_web=mine")
    #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
    #expect(!request.httpShouldHandleCookies)
    #expect(try JSONDecoder().decode([String: String].self, from: #require(request.httpBody)) == ["text": "Dentiste"])
    #expect(get(session, "/api/morning").httpMethod == "GET")
  }

  @Test("knows Health at an address")
  func answers() async {
    #expect(await Health.answers(server, send: network(["/healthz": (200, Data("ok\n".utf8))])))
    #expect(!(await Health.answers(server, send: network(["/healthz": (200, Data("<html>".utf8))]))))
    #expect(!(await Health.answers(server, send: network([:]))))
    #expect(!(await Health.answers(server) { _ in throw URLError(.cannotFindHost) }))
  }

  @Test("a sign-out forgets, any other refusal keeps what was read")
  func reading() {
    let visit = Visit(at: now, morning: nil, things: [], races: [])
    #expect(Reading(.success(visit), shelved: nil) == .read(visit))
    #expect(Reading(.failure(.signedOut), shelved: visit) == .signedOut)
    #expect(Reading(.failure(.unreachable), shelved: visit) == .read(visit))
    #expect(Reading(.failure(.unreachable), shelved: nil) == .unread)
  }

  @Test("a tick refused for a thing that is gone is no refusal any more")
  func gone() {
    let thing = Thing(id: "a", text: "Dentiste", due: nil)
    let there = Reading.read(Visit(at: now, morning: nil, things: [thing], races: []))
    let gone = Reading.read(Visit(at: now, morning: nil, things: [], races: []))
    #expect(standing(.said("non"), of: "a", in: gone) == nil)
    #expect(standing(.said("non"), of: "a", in: there) == .said("non"))
    #expect(standing(.said("non"), of: "a", in: .unread) == .said("non"))
    #expect(standing(.signedOut, of: "a", in: gone) == .signedOut)
    #expect(standing(.off, of: "a", in: gone) == .off)
  }
}
