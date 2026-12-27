import Foundation

/// One reading of the day: the fields a phone reads, and no other
public struct Visit: Codable, Equatable, Sendable {
  public let at: Date
  /// None while that part of Health is off
  public let morning: Morning?
  /// What is open: late, today's, the later ones then the undated, in the server's own order
  public let things: [Thing]
  public let races: [Race]
  /// None when it never came
  var weather: Forecast?

  /// One just ticked is gone before the next reading
  public func without(_ thing: Thing.ID) -> Visit {
    Visit(at: at, morning: morning, things: things.filter { $0.id != thing }, races: races, weather: weather)
  }
}

public struct Morning: Codable, Equatable, Sendable {
  public let day: String
  let decision: Decision
  let sleep: Sleep
  let today: Planned
  let status: Status?
  let pains: [Pain]
}

struct Decision: Codable, Equatable, Sendable { let text: String }
struct Planned: Codable, Equatable, Sendable { let sessions: [Workout] }
struct Workout: Codable, Equatable, Sendable { let done: Bool }
struct Status: Codable, Equatable, Sendable { let kind: String }
struct Pain: Codable, Equatable, Sendable { let latest: Double }

struct Sleep: Codable, Equatable, Sendable {
  /// Asleep by; none while the nights are too few for one (src/morning/morning.ts)
  let tonight: String?
  let sentence: String

  /// « Ce soir, endormi à 21:15, 30 min plus tôt, pour un lever à 06:20. »
  var first: String { "\(sentence.prefix { $0 != "." })." }

  /// The last clock of that first sentence
  var wake: String? {
    tonight == nil ? nil : first.matches(of: /\d\d:\d\d/).last.map { String($0.output) }
  }
}

public struct Thing: Codable, Equatable, Identifiable, Sendable {
  public let id: String
  public let text: String
  public let due: Due?
}

public struct Due: Codable, Equatable, Sendable {
  public let day: String
  public let clock: String?
}

public struct Race: Codable, Equatable, Sendable {
  let name: String
  let date: String
  let km: Double
}

public struct Coffee: Decodable, Equatable, Sendable { public let mg: Int }

/// `/api/memory`
struct Memory: Decodable, Sendable {
  let late, today, later, undated: [Thing]
  var open: [Thing] { late + today + later + undated }
}

/// `/api/races`, whose broken rows are left out (src/races/races.ts)
struct Races: Decodable, Sendable {
  struct Row: Decodable, Sendable {
    let whole: Race?
    private enum Key: CodingKey { case _tag }

    init(from decoder: any Decoder) throws {
      let tag = try decoder.container(keyedBy: Key.self).decode(String.self, forKey: ._tag)
      whole = tag == "Race" ? try Race(from: decoder) : nil
    }
  }
  let races: [Row]
}

/// The answer to something said to remember
struct Kept: Decodable { let kept: [Thing] }

/// What this phone knows of the day
public enum Reading: Equatable, Sendable {
  case signedOut
  /// Signed in, and nothing was ever read
  case unread
  case read(Visit)

  /// An answer is read, a sign-out forgets, and any other refusal keeps what is on the shelf
  public init(_ answer: Result<Visit, Refusal>, shelved: Visit?) {
    switch answer {
    case .success(let visit): self = .read(visit)
    case .failure(.signedOut): self = .signedOut
    case .failure: self = shelved.map(Reading.read) ?? .unread
    }
  }
}

/// What is left of a tick's refusal once the day was read again: nothing when the server spoke of a
/// thing the reading no longer has, forgotten or done elsewhere
public func standing(_ refusal: Refusal, of thing: Thing.ID, in reading: Reading) -> Refusal? {
  if case .said = refusal, case .read(let visit) = reading, !visit.things.contains(where: { $0.id == thing }) {
    return nil
  }
  return refusal
}
