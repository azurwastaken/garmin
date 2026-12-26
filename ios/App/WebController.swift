import UIKit
import UserNotifications
import WebKit

final class WebController: UIViewController {
  let web = WKWebView()
  let label = UILabel()
  let heard = UILabel()
  var came = "" { didSet { heard.text = came } }
  override func loadView() { view = web }
  override func viewDidLoad() {
    super.viewDidLoad()
    web.isOpaque = false
    web.backgroundColor = UIColor(named: "Launch")
    web.load(URLRequest(url: URL(string: ProcessInfo.processInfo.environment["SERVER"] ?? "http://localhost:3399/")!))
    label.accessibilityIdentifier = "probe"
    label.font = .systemFont(ofSize: 1)
    label.frame = CGRect(x: 0, y: 200, width: 10, height: 10)
    view.addSubview(label)
    heard.accessibilityIdentifier = "came"
    heard.font = .systemFont(ofSize: 1)
    heard.frame = CGRect(x: 0, y: 220, width: 10, height: 10)
    view.addSubview(heard)
    NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
      MainActor.assumeIsolated { self.tell() }
    }
  }
  func tell() {
    Task {
      let center = UNUserNotificationCenter.current()
      let allowed = (try? await center.requestAuthorization(options: [.alert])) ?? false
      let before = Probe.read()
      let wrote = Probe.write("app")
      let pending = await center.pendingNotificationRequests().map(\.identifier)
      label.text = "came [\(came)] allowed \(allowed) keychain \(before) wrote \(wrote) folder \(Probe.folder) pending \(pending) fonts \(["Newsreader-Regular", "Newsreader-Medium", "Archivo-Regular", "Archivo-SemiBold"].filter { UIFont(name: $0, size: 12) != nil })"
    }
  }
}
