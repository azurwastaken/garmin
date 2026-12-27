import UIKit
import UserNotifications
import WebKit

final class WebController: UIViewController {
  let given = ProcessInfo.processInfo.environment
  // The page's clock moved with its server's (SHIFT, ms), and every light its root takes, from the first
  static func clock(_ shift: String) -> String {
    """
    window.__shift = \(shift)
    {
      const Real = Date
      function Shifted(...args) { if (!new.target) return new Real(Real.now() + window.__shift).toString(); return args.length === 0 ? new Real(Real.now() + window.__shift) : new Real(...args) }
      Shifted.prototype = Real.prototype
      Shifted.now = () => Real.now() + window.__shift
      Shifted.parse = Real.parse
      Shifted.UTC = Real.UTC
      globalThis.Date = Shifted
    }
    window.__lights = []
    new MutationObserver((all) => { for (const m of all) if (m.target === document.documentElement) window.__lights.push(document.documentElement.dataset.light ?? null) }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-light'] })
    """
  }
  lazy var web: WKWebView = {
    let setup = WKWebViewConfiguration()
    if let shift = given["SHIFT"] {
      setup.userContentController.addUserScript(WKUserScript(source: Self.clock(shift), injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    return WKWebView(frame: .zero, configuration: setup)
  }()
  lazy var paths = (given["PATHS"] ?? "").split(separator: ",").map(String.init)
  func button(_ name: String, y: CGFloat, _ act: @escaping () -> Void) {
    let button = UIButton(type: .custom, primaryAction: UIAction { _ in act() })
    button.accessibilityIdentifier = name
    button.frame = CGRect(x: 0, y: y, width: 30, height: 30)
    view.addSubview(button)
  }
  func watch() {
    button("next", y: 300) { [unowned self] in
      guard !paths.isEmpty, let url = URL(string: paths.removeFirst(), relativeTo: URL(string: given["SERVER"]!)) else { return }
      web.load(URLRequest(url: url))
    }
    // The web's own form, filled from here: the simulator does not always show a page's fields to the test
    button("enter", y: 260) { [unowned self] in
      web.evaluateJavaScript("{ const field = document.querySelector('input[type=password]'); field.value = 'made-up-only'; field.form.requestSubmit() }")
    }
    button("later", y: 340) { [unowned self] in web.evaluateJavaScript("window.__shift += 3600000") }
    button("morning", y: 380) { [unowned self] in web.evaluateJavaScript("window.__shift += 16 * 3600000") }
    Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { _ in
      MainActor.assumeIsolated {
        self.web.evaluateJavaScript("""
        [location.pathname, document.readyState, document.documentElement.dataset.light, getComputedStyle(document.querySelector('.shell, .bare') ?? document.documentElement).getPropertyValue('--page').trim(), document.querySelector('meta[name=theme-color]')?.content, 'moved', JSON.stringify(window.__lights), 'wide', document.documentElement.scrollWidth, innerWidth].join(' ')
        """) { said, _ in self.label.text = said as? String }
      }
    }
  }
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
    if given["SHIFT"] != nil { return watch() }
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
