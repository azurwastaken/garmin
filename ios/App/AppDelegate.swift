import BackgroundTasks
import HealthCore
import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  /// The background task's name (ios/project.yml)
  private static let round = "\(Bundle.main.bundleIdentifier ?? "").round"

  func application(_: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    let done = UNNotificationAction(identifier: Reminding.done, title: "C’est fait")
    let center = UNUserNotificationCenter.current()
    center.setNotificationCategories([UNNotificationCategory(identifier: Reminding.category, actions: [done], intentIdentifiers: [])])
    center.delegate = self
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.round, using: .main) { task in
      MainActor.assumeIsolated {
        Self.askForRound()
        let round = Task {
          await Round.run(at: .now)
          task.setTaskCompleted(success: true)
        }
        task.expirationHandler = { round.cancel() }
      }
    }
    return true
  }

  /// A round from time to time, when iOS finds the moment
  static func askForRound() {
    let request = BGAppRefreshTaskRequest(identifier: round)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 3600)
    try? BGTaskScheduler.shared.submit(request)
  }

  /// « C’est fait », or a tap on the notification
  nonisolated func userNotificationCenter(
    _: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler heard: @escaping @Sendable () -> Void
  ) {
    let request = response.notification.request
    let (thing, text, done) = (request.identifier, request.content.body, response.actionIdentifier == Reminding.done)
    Task { @MainActor in
      if done {
        do throws(Refusal) { try await Round.done(thing, at: .now) } catch { await Reminding.again(thing, text, error) }
      } else {
        Door.shared.enter(.page(.memory))
      }
      heard()
    }
  }

  nonisolated func userNotificationCenter(
    _: UNUserNotificationCenter, willPresent _: UNNotification,
    withCompletionHandler present: @escaping (UNNotificationPresentationOptions) -> Void
  ) { present([.banner, .list, .sound]) }
}
