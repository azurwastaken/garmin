import Foundation

/// What a widget shows: one sentence always, and what is to remember by today
public struct Glance: Equatable, Sendable {
  public let words: String
  /// The lock screen's
  public let short: String
  /// Due that day or before, in the visit's order
  public let things: [Thing]

  public init(_ reading: Reading, at now: Date) {
    switch reading {
    case .signedOut: self.init(Refusal.signedOut.words)
    case .unread: self.init(Refusal.unreachable.words)
    case .read(let visit): self.init(visit, at: now)
    }
  }

  private init(_ words: String, short: String? = nil, things: [Thing] = []) {
    self.words = words
    self.short = short ?? words
    self.things = things
  }

  /// The first line that holds
  private init(_ visit: Visit, at now: Date) {
    let sleep = visit.morning?.sleep
    let day = Paris.waking(now, wake: sleep?.wake)
    let things = visit.things.filter { ($0.due?.day).map { $0 <= day } ?? false }
    let race = visit.race(on: day)
    let bed = sleep?.tonight.flatMap { Paris.night(day, $0) }

    if visit.day < day {
      self.init("Ouvre Health pour lire ta journée.", things: things)
    } else if let sleep, let clock = sleep.tonight, let bed, now < bed, now >= visit.evening(of: day, before: bed) {
      self.init(sleep.first, short: "Au lit à \(clock)", things: things)
    } else if [bed, Paris.instant(day, "23:00")].contains(where: { $0.map { now >= $0 } ?? false }) {
      self.init("Il est l’heure de dormir.", things: things)
    } else if let race {
      let km = race.km.formatted(.number.precision(.fractionLength(0...1)).locale(Paris.french))
      self.init("C’est jour de course, \(race.name), \(km) km.", short: "Jour de course, \(race.name)", things: things)
    } else if let morning = visit.morning {
      self.init(morning.decision.text, things: things)
    } else {
      self.init(things.isEmpty ? "Rien à retenir aujourd’hui." : "À retenir aujourd’hui.", things: things)
    }
  }

  /// For « Ma journée »
  public var spoken: String {
    let list = things.map(\.text).formatted(.list(type: .and).locale(Paris.french))
    return ([words] + (things.isEmpty ? [] : ["À retenir, \(list)"]))
      .map { $0.hasSuffix(".") ? $0 : "\($0)." }
      .joined(separator: " ")
  }
}

extension Visit {
  /// The day it tells
  fileprivate var day: String { morning?.day ?? Paris.day(of: at) }

  /// The race of a day, unless an illness, an injury or a pain that stops a run keeps one away
  /// (racePlanLine, src/day/brief.ts)
  fileprivate func race(on day: String) -> Race? {
    let away = morning.map { ["ill", "injured"].contains($0.status?.kind) || $0.pains.contains { $0.latest >= 5 } } ?? false
    return away ? nil : races.first { $0.date == day }
  }

  /// When the evening comes: at 20:00 or 90 minutes before bed, whichever is first (src/day/moments.ts),
  /// and at 18:00 already when no session nor race is left
  fileprivate func evening(of day: String, before bed: Date) -> Date {
    let left = race(on: day) != nil || morning?.today.sessions.contains { !$0.done } == true
    return min(Paris.instant(day, left ? "20:00" : "18:00") ?? bed, bed.addingTimeInterval(-90 * 60))
  }
}

/// What a widget shows from a minute on
public struct Moment: Equatable, Sendable {
  public let date: Date
  public let glance: Glance
  public let sky: Sky
  public var weather: Weather?

  public init(_ reading: Reading, at date: Date) {
    self.date = date
    glance = Glance(reading, at: date)
    sky = Sky(at: date)
    if case .read(let visit) = reading { weather = visit.weather?.weather(at: date) }
  }
}

/// The widget's hours ahead: one moment now, then one at each whole minute that changes something
public func moments(of reading: Reading, from: Date, until: Date) -> [Moment] {
  let next = (from.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60 + 60
  return stride(from: next, through: until.timeIntervalSinceReferenceDate, by: 60)
    .reduce(into: [Moment(reading, at: from)]) { kept, minute in
      let moment = Moment(reading, at: Date(timeIntervalSinceReferenceDate: minute))
      if moment.glance != kept.last?.glance || moment.sky != kept.last?.sky || moment.weather != kept.last?.weather {
        kept.append(moment)
      }
    }
}
