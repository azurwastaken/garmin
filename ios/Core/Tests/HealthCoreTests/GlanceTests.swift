import Foundation
import Testing

@testable import HealthCore

@Suite("What a widget says, and when")
struct GlanceTests {
  static let day = "2026-12-26"
  static let evening = "Ce soir, endormi à 21:15, 30 min plus tôt, pour un lever à 06:20."
  static let trail = Race(name: "Trail du Test", date: day, km: 42.195)

  private func at(_ clock: String, on day: String = day) -> Date { Paris.instant(day, clock)! }

  private func visit(
    read: String = "07:45", on day: String = day, tonight: String? = "21:15", sentence: String? = nil, sessions: [Bool] = [],
    status: String? = nil, pains: [Double] = [], things: [Thing] = [], races: [Race] = []
  ) -> Visit {
    let words = sentence ?? (tonight == nil ? "Trop peu de nuits. À revoir." : "\(Self.evening) 4 h 30 de dette. Pas plus tôt.")
    let morning = Morning(
      day: day, decision: Decision(text: "Fais la séance prévue"), sleep: Sleep(tonight: tonight, sentence: words),
      today: Planned(sessions: sessions.map(Workout.init)), status: status.map(Status.init), pains: pains.map(Pain.init))
    return Visit(at: at(read, on: day), morning: morning, things: things, races: races)
  }

  private func words(_ visit: Visit, _ clock: String, on day: String = day) -> String {
    Glance(.read(visit), at: at(clock, on: day)).words
  }

  private let sleep = "Il est l’heure de dormir."
  private let decision = "Fais la séance prévue"
  private let stale = "Ouvre Health pour lire ta journée."

  @Test("signed out, or never read")
  func nothing() {
    #expect(Glance(.signedOut, at: at("08:00")).words == "Ouvre Health et connecte-toi.")
    #expect(Glance(.unread, at: at("08:00")).short == "Health ne répond pas.")
  }

  @Test("the day's decision, then the evening from 18:00 when nothing is left, then the night")
  func through() {
    let free = visit()
    for (clock, said) in [
      ("08:00", decision), ("17:59", decision), ("18:00", Self.evening), ("21:14", Self.evening), ("21:15", sleep), ("23:30", sleep),
    ] { #expect(words(free, clock) == said, "\(clock)") }
    #expect(Glance(.read(free), at: at("19:00")).short == "Au lit à 21:15")
    #expect(Glance(.read(free), at: at("08:00")).short == decision)
    // Until the day begins
    #expect(words(free, "03:00", on: "2026-12-27") == sleep)
  }

  @Test("a session left keeps the evening for 90 minutes before bed, or 20:00")
  func session() {
    let left = visit(sessions: [true, false])
    #expect(words(left, "19:44") == decision)
    #expect(words(left, "19:45") == Self.evening)
    #expect(words(visit(sessions: [true]), "18:00") == Self.evening)
    let late = visit(tonight: "23:30", sessions: [false])
    #expect(words(late, "19:59") == decision)
    #expect(words(late, "20:00") == Self.evening)
  }

  @Test("a bedtime past midnight")
  func midnight() {
    let owl = visit(tonight: "00:15")
    #expect(words(owl, "18:00") == Self.evening)
    #expect(words(owl, "23:30") == Self.evening)
    #expect(words(owl, "00:05", on: "2026-12-27") == Self.evening)
    #expect(words(owl, "00:15", on: "2026-12-27") == sleep)
  }

  @Test("no bedtime, no evening: the site's own night")
  func none() {
    let few = visit(tonight: nil)
    #expect(words(few, "22:59") == decision)
    #expect(words(few, "23:00") == sleep)
    #expect(words(few, "04:59", on: "2026-12-27") == sleep)
  }

  @Test("a reading of another day is not today's")
  func old() {
    let yesterday = visit(read: "23:50")
    #expect(words(yesterday, "00:30", on: "2026-12-27") == sleep)
    #expect(words(yesterday, "06:00", on: "2026-12-27") == stale)
    // The server's day begins at midnight, one's own when one wakes
    let night = visit(read: "00:30", on: "2026-12-27")
    #expect(words(night, "00:31", on: "2026-12-27") == sleep)
    #expect(words(night, "07:00", on: "2026-12-27") == decision)
  }

  @Test("up two hours before the wake is the morning already")
  func early() {
    let yesterday = visit()
    #expect(words(yesterday, "04:10", on: "2026-12-27") == sleep)
    #expect(words(yesterday, "04:30", on: "2026-12-27") == stale)
    #expect(Paris.waking(at("04:59"), wake: "09:00") == "2026-12-25")
    #expect(Paris.waking(at("05:00"), wake: "09:00") == Self.day)
    #expect(Paris.waking(at("03:00"), wake: nil) == "2026-12-25")
  }

  @Test("the wake is read in the server's own sentence")
  func wake() throws {
    let morning = try JSONDecoder().decode(Morning.self, from: answer("morning"))
    #expect(morning.sleep.wake == "06:20")
    #expect(morning.sleep.first.hasPrefix("Ce soir, endormi à \(try #require(morning.sleep.tonight))"))
    #expect(morning.sleep.first.hasSuffix("pour un lever à 06:20."))
    #expect(Sleep(tonight: "21:15", sentence: "\(Self.evening) Debout à 07:00.").wake == "06:20")
  }

  @Test("a race day, unless something keeps its runner away")
  func race() {
    let racing = visit(sessions: [], races: [Self.trail])
    #expect(words(racing, "08:00") == "C’est jour de course, Trail du Test, 42,2 km.")
    #expect(Glance(.read(racing), at: at("08:00")).short == "Jour de course, Trail du Test")
    #expect(words(racing, "18:00") == "C’est jour de course, Trail du Test, 42,2 km.")
    #expect(words(racing, "19:45") == Self.evening)
    for away in [
      visit(status: "ill", races: [Self.trail]), visit(status: "injured", races: [Self.trail]), visit(pains: [2, 5], races: [Self.trail]),
      visit(races: [Race(name: "Autre", date: "2026-12-27", km: 10)]),
    ] { #expect(words(away, "08:00") == decision) }
    #expect(words(visit(status: "travel", pains: [4], races: [Self.trail]), "08:00") != decision)
    let alone = Visit(at: at("07:00"), morning: nil, things: [], races: [Race(name: "Dix", date: Self.day, km: 10)])
    #expect(words(alone, "08:00") == "C’est jour de course, Dix, 10 km.")
    #expect(words(alone, "23:00") == sleep)
  }

  @Test("what is to remember by today, and the words without a morning")
  func things() {
    func thing(_ id: String, _ day: String?) -> Thing { Thing(id: id, text: "Chose \(id)", due: day.map { Due(day: $0, clock: nil) }) }
    let all = [thing("a", "2026-12-24"), thing("b", Self.day), thing("c", "2026-12-27"), thing("d", nil)]
    let glance = Glance(.read(visit(things: all)), at: at("08:00"))
    #expect(glance.things.map(\.id) == ["a", "b"])
    #expect(glance.spoken == "Fais la séance prévue. À retenir, Chose a et Chose b.")
    #expect(Glance(.read(visit()), at: at("19:00")).spoken == Self.evening)
    // Yesterday's reading still knows what was for today
    #expect(Glance(.read(visit(things: all)), at: at("08:00", on: "2026-12-27")).things.map(\.id) == ["a", "b", "c"])
    let off = Visit(at: at("07:00"), morning: nil, things: all, races: [])
    #expect(words(off, "08:00") == "À retenir aujourd’hui.")
    #expect(words(off.without("a").without("b"), "08:00") == "Rien à retenir aujourd’hui.")
    #expect(words(off, "08:00", on: "2026-12-27") == stale)
  }

  @Test("the light is the site's, minute for minute")
  func sky() throws {
    let site = try JSONDecoder().decode([String: String].self, from: answer("sky"))
    #expect(site.count == 32)
    let names = ["golden": Sky.dawn, "day": .noon, "night": .night]
    for (at, light) in site {
      #expect(Sky(at: Date(timeIntervalSince1970: try #require(Double(at)))) == names[light], "\(at) \(light)")
    }
  }

  @Test("a widget changes at the minutes that say something else, and at no other")
  func moments() {
    let read = Reading.read(visit(sessions: [false]))
    let ahead = HealthCore.moments(of: read, from: at("16:30").addingTimeInterval(12), until: at("22:30"))
    #expect(ahead.map { Paris.minute(of: $0.date) } == [16 * 60 + 30, 17 * 60 + 45, 19 * 60 + 45, 21 * 60 + 15])
    #expect(ahead.map(\.sky) == [.dawn, .night, .night, .night])
    #expect(ahead.map(\.glance.words) == [decision, decision, Self.evening, sleep])
    #expect(ahead[0].date == at("16:30").addingTimeInterval(12))
    #expect(ahead[1].date == at("17:45"))
  }

  @Test("Paris's own words and hours, wherever the phone is")
  func paris() {
    #expect(Paris.day(of: Date(timeIntervalSince1970: 1_798_326_000)) == "2026-12-27")
    #expect(Paris.said("2026-12-29", today: Self.day) == "mardi 29 décembre")
    #expect(Paris.said("2027-01-01", today: Self.day) == "vendredi 1er janvier 2027")
    #expect(Paris.instant("2026-07-14", "12:00")?.timeIntervalSince1970 == 1_784_023_200)
    #expect(Paris.instant("hier", "12:00") == nil)
    #expect(Paris.night(Self.day, "00:15") == at("00:15", on: "2026-12-27"))
    #expect(Paris.night(Self.day, "midi") == nil)
  }
}
