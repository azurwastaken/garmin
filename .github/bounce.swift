import AppKit
import WebKit

// bounce <base> <out dir> <name> <css>: in the Mac's own WebKit, where the bar and « Dis-moi » stand on
// each page, down it, and while it is pulled past its top; `css` is added to each page
final class Loads: NSObject, WKNavigationDelegate {
  var done: CheckedContinuation<Void, Never>?
  func end() { done?.resume(); done = nil }
  func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) { end() }
  func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { print("PROBE failed", error.localizedDescription); end() }
  func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { print("PROBE failed", error.localizedDescription); end() }
}

@MainActor func run() async {
  let given = CommandLine.arguments
  let base = URL(string: given[1])!, out = given[2], name = given[3], css = given[4]
  let setup = WKWebViewConfiguration()
  setup.websiteDataStore = .nonPersistent()
  setup.userContentController.addUserScript(WKUserScript(source: "{ const s = document.createElement('style'); s.textContent = `\(css)`; document.head.append(s) }", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
  let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 720), configuration: setup)
  let window = NSWindow(contentRect: web.frame, styleMask: [.borderless], backing: .buffered, defer: false)
  window.contentView = web
  window.setFrameOrigin(.zero)
  window.level = .floating
  window.orderFrontRegardless()
  let loads = Loads()
  web.navigationDelegate = loads
  func go(_ act: () -> Void) async { await withCheckedContinuation { loads.done = $0; act() } }
  func wait(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }
  func say(_ when: String) async {
    let script = """
      [location.pathname, 'y', scrollY.toFixed(1), 'room', innerWidth - document.documentElement.clientWidth].concat(['.places', '.say-button', '.say-button .icon', '.view'].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return `${s} ${r?.x.toFixed(1)},${r?.y.toFixed(1)}` })).join(' ')
      """
    print("PROBE", name, when, (try? await web.evaluateJavaScript(script)) ?? "nothing")
  }
  func picture(_ what: String) {
    let shot = Process()
    shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    shot.arguments = ["-x", "-o", "-l", String(window.windowNumber), "\(out)/\(name)-\(what).png"]
    try? shot.run(); shot.waitUntilExit()
    if shot.terminationStatus != 0 { print("PROBE no picture", what, shot.terminationStatus) }
  }
  let tall = NSScreen.screens[0].frame.height
  func wheel(_ by: Int32, _ phase: Int64) {
    let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: by, wheel2: 0, wheel3: 0)!
    event.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    event.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
    event.location = CGPoint(x: 640, y: tall - 300)
    web.scrollWheel(with: NSEvent(cgEvent: event)!)
  }
  print("PROBE", name, "scrollers", NSScroller.preferredScrollerStyle.rawValue, "screen", NSScreen.screens[0].frame)
  await go { web.load(URLRequest(url: URL(string: "/login", relativeTo: base)!)) }
  await go { web.evaluateJavaScript("{ const field = document.querySelector('input[type=password]'); field.value = 'made-up-only'; field.form.requestSubmit() }") }
  for path in ["/", "/sleep", "/repas"] {
    await go { web.load(URLRequest(url: URL(string: path, relativeTo: base)!)) }
    await wait(1.5)
    await say("top")
    if path == "/" { picture("top") }
    // Pulled down at its top, and held there
    wheel(1, 1)
    for _ in 0..<14 { wheel(24, 2); await wait(0.016) }
    await wait(0.1)
    await say("pulled")
    if path == "/" { picture("pulled") }
    wheel(0, 4)
    await wait(1)
    await say("let go")
    _ = try? await web.evaluateJavaScript("scrollTo(0, 300)")
    await wait(0.4)
    await say("300 down")
    _ = try? await web.evaluateJavaScript("scrollTo(0, 100000)")
    await wait(0.4)
    await say("end")
  }
}

NSApplication.shared.setActivationPolicy(.accessory)
Task { @MainActor in
  await run()
  exit(0)
}
NSApplication.shared.run()
