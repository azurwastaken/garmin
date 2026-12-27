import AppKit
import WebKit

// shots <base> <shift ms> <out dir> <light> <widths> <path>...: the pages as the Mac's own WebKit draws
// them, the page's clock moved as its server's
final class Loads: NSObject, WKNavigationDelegate {
  var done: CheckedContinuation<Void, Never>?
  func end() { done?.resume(); done = nil }
  func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) { end() }
  func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { print("PROBE failed", error.localizedDescription); end() }
  func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { print("PROBE failed", error.localizedDescription); end() }
}

let clock = """
window.__shift = SHIFT
{
  const Real = Date
  function Shifted(...args) { if (!new.target) return new Real(Real.now() + window.__shift).toString(); return args.length === 0 ? new Real(Real.now() + window.__shift) : new Real(...args) }
  Shifted.prototype = Real.prototype
  Shifted.now = () => Real.now() + window.__shift
  Shifted.parse = Real.parse
  Shifted.UTC = Real.UTC
  globalThis.Date = Shifted
}
"""

@MainActor func run() async {
  let given = CommandLine.arguments
  let base = URL(string: given[1])!, out = given[3], light = given[4]
  let around = ProcessInfo.processInfo.environment
  let tall = Double(around["TALL"] ?? "") ?? 1100, wait = Double(around["WAIT"] ?? "") ?? 1.2
  let widths = given[5].split(separator: ",").compactMap { Double($0) }
  let setup = WKWebViewConfiguration()
  setup.websiteDataStore = .nonPersistent()
  setup.userContentController.addUserScript(WKUserScript(source: clock.replacingOccurrences(of: "SHIFT", with: given[2]), injectionTime: .atDocumentStart, forMainFrameOnly: true))
  let web = WKWebView(frame: NSRect(x: 0, y: 0, width: widths[0], height: tall), configuration: setup)
  let window = NSWindow(contentRect: web.frame, styleMask: [.borderless], backing: .buffered, defer: false)
  window.contentView = web
  window.orderFrontRegardless()
  let loads = Loads()
  web.navigationDelegate = loads
  func go(_ act: () -> Void) async { await withCheckedContinuation { loads.done = $0; act() } }
  await go { web.load(URLRequest(url: URL(string: "/login", relativeTo: base)!)) }
  await go { web.evaluateJavaScript("{ const field = document.querySelector('input[type=password]'); field.value = 'made-up-only'; field.form.requestSubmit() }") }
  func picture(_ path: String, _ width: Double, _ more: String = "") async {
    let said = try? await web.evaluateJavaScript("[location.pathname, document.documentElement.dataset.light, innerWidth, document.documentElement.scrollWidth, getComputedStyle(document.querySelector('.shell') ?? document.body, '::before').backgroundPosition, getComputedStyle(document.querySelector('.shell') ?? document.body, '::before').backgroundBlendMode, 'canvas', document.querySelectorAll('canvas').length].join(' ')")
    print("PROBE mac", light, more, said ?? "nothing")
    guard let image = try? await web.takeSnapshot(configuration: nil), let tiff = image.tiffRepresentation, let bits = NSBitmapImageRep(data: tiff) else { print("PROBE no picture"); return }
    let name = path == "/" ? "home" : path.dropFirst().replacingOccurrences(of: "/", with: "-")
    try? bits.representation(using: .jpeg, properties: [.compressionFactor: 0.82])?.write(to: URL(fileURLWithPath: "\(out)/\(light)-\(name)-\(Int(width))\(more).jpg"))
  }
  for path in given[6...] {
    await go { web.load(URLRequest(url: URL(string: path, relativeTo: base)!)) }
    for width in widths {
      window.setContentSize(NSSize(width: width, height: tall))
      try? await Task.sleep(for: .seconds(wait))
      await picture(path, width)
    }
    // The page left open, its clock an hour or more ahead
    guard let later = around["LATER"] else { continue }
    _ = try? await web.evaluateJavaScript("window.__shift += \(later); 0")
    let start = Date()
    while Date().timeIntervalSince(start) < 80, (try? await web.evaluateJavaScript("document.documentElement.dataset.light")) as? String == light { try? await Task.sleep(for: .seconds(0.5)) }
    print("PROBE mac", light, "changed after", Date().timeIntervalSince(start))
    try? await Task.sleep(for: .seconds(3))
    await picture(path, widths.last!, "-later")
  }
}

NSApplication.shared.setActivationPolicy(.accessory)
Task { @MainActor in
  await run()
  exit(0)
}
NSApplication.shared.run()
