import HealthCore
import UIKit
import UserNotifications
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { true }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    let web = WebController()
    web.came = "connected with urls \(options.urlContexts.map(\.url.absoluteString)) activities \(options.userActivities.map { "\($0.activityType) \($0.userInfo ?? [:])" })"
    window.rootViewController = web
    window.makeKeyAndVisible()
    self.window = window
  }
  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    (window?.rootViewController as? WebController)?.came += " then urls \(contexts.map(\.url.absoluteString))"
  }
  func scene(_ scene: UIScene, continue activity: NSUserActivity) {
    (window?.rootViewController as? WebController)?.came += " then activity \(activity.activityType) \(activity.userInfo ?? [:])"
  }
  func sceneDidBecomeActive(_ scene: UIScene) { (window?.rootViewController as? WebController)?.came += " then active" }
}
