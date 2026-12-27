import Foundation
import Testing

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

@testable import HealthCore

@Suite("Paris's weather")
struct WeatherTests {
  /// Open-Meteo's own answer, asked by hand at 13:20 in Paris on that day
  private let forecast: Forecast
  init() throws { forecast = try JSONDecoder().decode(Forecast.self, from: answer("weather")) }

  private func at(_ clock: String, on day: String = "2026-12-27") -> Date { Paris.instant(day, clock)! }

  @Test("each hour has its own, as the service answers it")
  func hours() {
    #expect(forecast.weather(at: at("13:00")) == Weather(degrees: 10.4, code: 61, day: true))
    #expect(forecast.weather(at: at("13:59")) == Weather(degrees: 10, code: 61, day: true))
    #expect(forecast.weather(at: at("14:00")) == Weather(degrees: 10.9, code: 3, day: true))
    #expect(forecast.weather(at: at("22:30"))?.symbol == "cloud.moon.fill")
    #expect(forecast.weather(at: at("12:59", on: "2026-12-28")) == Weather(degrees: 11, code: 61, day: true))
    #expect(forecast.weather(at: at("12:59")) == nil)
    #expect(forecast.weather(at: at("13:00", on: "2026-12-28")) == nil)
  }

  @Test("a clear sky has the landscape's sun, then its moon")
  func clear() {
    let clear = Forecast(hourly: .init(time: [at("17:00").timeIntervalSince1970], degrees: [-0.4], code: [0]))
    #expect(clear.weather(at: at("17:44"))?.symbol == "sun.max.fill")
    #expect(clear.weather(at: at("17:45"))?.symbol == "moon.stars.fill")
    #expect(clear.weather(at: at("17:45"))?.degrees == 0)
  }

  @Test("lists cut short give what they hold whole")
  func short() {
    let cut = Forecast(hourly: .init(time: [0, 3600], degrees: [1.5, 2], code: [0]))
    #expect(cut.weather(at: Date(timeIntervalSince1970: 60))?.degrees == 2)
    #expect(cut.weather(at: Date(timeIntervalSince1970: 3660)) == nil)
  }

  @Test("every code the service lists has its word")
  func codes() {
    let said = [
      "soleil": [0], "éclaircies": [1, 2], "nuages": [3], "brouillard": [45, 48], "bruine": [51, 53, 55, 56, 57],
      "pluie": [61, 63, 65, 66, 67, 80, 81, 82], "neige": [71, 73, 75, 77, 85, 86], "orage": [95, 96, 99],
    ]
    for (words, codes) in said {
      for code in codes { #expect(Weather(degrees: 0, code: code, day: true).words == words, "\(code)") }
    }
  }

  @Test("a visit carries it, asked for without the session; when it does not come, the last visit's stays")
  func visit() async throws {
    let session = Session(server: Server(typed: "sante.exemple.fr")!, value: "mine")
    let given = try answer("weather")
    /// Every part of the day off, and what the service sends
    func visit(after last: Visit? = nil, _ sent: @escaping @Sendable () throws -> Data) async throws -> Visit {
      try await Health(session) { request in
        let url = try #require(request.url)
        let theirs = url == Forecast.paris
        #expect(theirs == (request.value(forHTTPHeaderField: "Cookie") == nil))
        let response = HTTPURLResponse(url: url, statusCode: theirs ? 200 : 404, httpVersion: nil, headerFields: nil)
        return (theirs ? try sent() : Data(), try #require(response))
      }.visit(at: at("13:20"), after: last)
    }
    let whole = try await visit { given }
    #expect(whole.weather == forecast)
    #expect(try JSONDecoder().decode(Visit.self, from: JSONEncoder().encode(whole)) == whole)
    #expect(whole.without("a") == whole)
    for last in [nil, whole] {
      #expect(try await visit(after: last) { Data(#"{"error":true}"#.utf8) }.weather == last?.weather)
      #expect(try await visit(after: last) { throw URLError(.timedOut) }.weather == last?.weather)
    }
  }

  @Test("a widget changes at the hour that brings another weather")
  func moments() {
    let read = Visit(at: at("12:55"), morning: nil, things: [], races: [], weather: forecast)
    let ahead = HealthCore.moments(of: .read(read), from: at("12:55"), until: at("16:00"))
    #expect(ahead.map { Paris.minute(of: $0.date) } == [12 * 60 + 55, 13 * 60, 14 * 60])
    #expect(ahead.map { $0.weather?.words } == [nil, "pluie", "nuages"])
  }
}
