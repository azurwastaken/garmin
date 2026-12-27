import HealthCore
import SwiftUI
import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  private var web: WebController? { window?.rootViewController as? WebController }

  func scene(_ scene: UIScene, willConnectTo _: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    window = UIWindow(windowScene: scene)
    show((try? Vault.access())?.server)
    window?.makeKeyAndVisible()
    enter(options.urlContexts)
  }

  /// The site, or first the address of one's own
  private func show(_ server: Server?) {
    guard let server else {
      Door.shared.opens = nil
      let kept = (try? Vault.access())?.server
      window?.rootViewController = UIHostingController(
        rootView: AddressView(kept) { [unowned self] server in
          // The same one keeps its session
          if server != kept { Vault.keep(.signedOut(server)) }
          show(server)
        })
      return
    }
    let web = WebController(
      server, entering: .page(.home), changed: { [unowned self] in tend() }, changeAddress: { [unowned self] in show(nil) })
    window?.rootViewController = web
    Door.shared.opens = { [unowned web] in web.enter($0) }
  }

  func scene(_: UIScene, openURLContexts links: Set<UIOpenURLContext>) { enter(links) }

  /// A widget's tap
  private func enter(_ links: Set<UIOpenURLContext>) {
    if let place = links.lazy.compactMap({ Place(link: $0.url) }).first { Door.shared.enter(.page(place)) }
  }

  /// iOS takes back the scene of an app left behind: what comes then waits for the next one
  func sceneDidDisconnect(_: UIScene) { Door.shared.opens = nil }

  func sceneDidBecomeActive(_: UIScene) {
    web?.returned()
    tend()
  }

  /// Once active, and each time a page has changed who is signed in
  private func tend() {
    Task {
      let (_, planned) = await Round.run(at: .now)
      if await Reminding.ask(for: planned) { await Reminding.plan(planned) }
      // Signed out from another browser, or signed in again in the share sheet
      web?.follow()
    }
  }

  /// What was just noted in the site is planned at once
  func sceneDidEnterBackground(_: UIScene) {
    AppDelegate.askForRound()
    let time = UIApplication.shared.beginBackgroundTask()
    Task {
      await Round.run(at: .now)
      UIApplication.shared.endBackgroundTask(time)
    }
  }
}
