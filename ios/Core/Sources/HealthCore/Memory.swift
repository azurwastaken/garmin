import Foundation

/// A notification to come, at an hour of Paris
public struct Reminder: Equatable, Sendable {
  public let id: Thing.ID
  public let text: String
  public let at: DateComponents
}

/// Each dated thing to come, at its clock or at 09:00: the next 60, iOS keeping 64
public func reminders(for things: [Thing], after now: Date) -> [Reminder] {
  things
    .compactMap { thing -> (date: Date, reminder: Reminder)? in
      guard let due = thing.due, let at = Paris.parts(due.day, due.clock ?? "09:00"), let date = Paris.calendar.date(from: at),
        date > now
      else { return nil }
      return (date, Reminder(id: thing.id, text: thing.text, at: at))
    }
    .sorted { $0.date < $1.date }
    .prefix(60)
    .map(\.reminder)
}

/// What is said back once something is kept, a wrong date being seen at once (keptWords,
/// src/ui/memory/words.ts)
public func saidBack(_ kept: [Thing], today: String) -> String {
  guard let thing = kept.first, kept.count == 1 else { return "\(kept.count) choses gardées." }
  guard let due = thing.due else { return "Gardé, sans date." }
  return "Gardé pour le \(Paris.said(due.day, today: today))\(due.clock.map { " à \($0)" } ?? "")."
}
