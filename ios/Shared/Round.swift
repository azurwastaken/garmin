import Foundation
import HealthCore
import UserNotifications
import WidgetKit

/// One reading of the day for the whole phone: its widgets, its reminders, what Siri says
enum Round {
  /// The shelf's, when it is younger than `age`; else the server's, put on the shelf
  static func read(at now: Date, within age: TimeInterval = 0) async -> Reading {
    let shelved = Shelf.visit()
    if let shelved, (0..<age).contains(now.timeIntervalSince(shelved.at)) { return .read(shelved) }
    let answer: Result<Visit, Refusal>
    do throws(Refusal) {
      let visit = try await asking { health async throws(Refusal) in try await health.visit(at: now) }
      Shelf.put(visit)
      answer = .success(visit)
    } catch {
      if error == .signedOut { Shelf.put(nil) }
      answer = .failure(error)
    }
    return Reading(answer, shelved: shelved)
  }

  /// The reminders planned again, unless nothing was read; the ones planned
  @discardableResult static func plan(_ reading: Reading, at now: Date) async -> [Reminder] {
    let things: [Thing]
    switch reading {
    case .unread: return []
    case .signedOut: things = []
    case .read(let visit): things = visit.things
    }
    let planned = reminders(for: things, after: now)
    await Reminding.plan(planned)
    return planned
  }

  /// Read, plan, redraw the widgets
  @discardableResult static func run(at now: Date) async -> (reading: Reading, planned: [Reminder]) {
    let reading = await read(at: now)
    let planned = await plan(reading, at: now)
    WidgetCenter.shared.reloadAllTimelines()
    return (reading, planned)
  }

  /// A thing ticked. Kept, it leaves the shelf before the next reading, which can fail.
  static func done(_ thing: Thing.ID, at now: Date) async throws(Refusal) {
    do throws(Refusal) {
      try await asking { health async throws(Refusal) in try await health.tick(thing) }
    } catch {
      // Nothing new to read
      if error == .unreachable { throw error }
      if let left = standing(error, of: thing, in: await run(at: now).reading) { throw left }
      return
    }
    Shelf.put(Shelf.visit()?.without(thing))
    await run(at: now)
  }
}

/// The notifications of what is to remember
enum Reminding {
  /// Its category, whose one action is « C’est fait » (App/AppDelegate.swift)
  static let category = "thing"
  static let done = "done"

  /// Asks the owner for notifications, once, when there is one to plan: true when they have just said yes
  static func ask(for reminders: [Reminder]) async -> Bool {
    let center = UNUserNotificationCenter.current()
    guard !reminders.isEmpty, await center.notificationSettings().authorizationStatus == .notDetermined else { return false }
    return (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
  }

  /// These, in place of every pending one
  static func plan(_ reminders: [Reminder]) async {
    let center = UNUserNotificationCenter.current()
    let planned = Set(reminders.map(\.id))
    let gone = await center.pendingNotificationRequests().map(\.identifier).filter { !planned.contains($0) }
    center.removePendingNotificationRequests(withIdentifiers: gone)
    for reminder in reminders {
      let content = UNMutableNotificationContent()
      content.title = "À retenir"
      content.body = reminder.text
      content.sound = .default
      content.categoryIdentifier = category
      let trigger = UNCalendarNotificationTrigger(dateMatching: reminder.at, repeats: false)
      try? await center.add(UNNotificationRequest(identifier: reminder.id, content: content, trigger: trigger))
    }
  }

  /// A « C’est fait » that was not kept: the same notification back at once, and why
  static func again(_ request: UNNotificationRequest, _ refusal: Refusal) async {
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return }
    content.subtitle = refusal.words
    try? await UNUserNotificationCenter.current()
      .add(UNNotificationRequest(identifier: request.identifier, content: content, trigger: nil))
  }
}
