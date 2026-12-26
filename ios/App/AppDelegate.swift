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
    web.came = "cold " + options.urlContexts.map(\.url.absoluteString).joined(separator: " ")
    window.rootViewController = web
    window.makeKeyAndVisible()
    self.window = window
  }
  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    (window?.rootViewController as? WebController)?.came = "warm " + contexts.map(\.url.absoluteString).joined(separator: " ")
  }
}
