import SwiftUI
import Testing
import UIKit
import UserNotifications
import WebKit
@testable import Health

@MainActor @Suite struct HostedTests {
  @Test func keychainAndPictures() {
    #expect(Probe.write("test") == 0)
    #expect(Probe.read() == "test")
    #expect(UIImage(named: "dawn-square.webp") != nil)
    #expect(UIFont(name: "Newsreader-Regular", size: 12) != nil)
    print("PROBE group \(Probe.group) folder \(Probe.folder)")
  }

  // What the site finds in a web view of an app
  @Test func site() async throws {
    let server = ProcessInfo.processInfo.environment["SERVER"] ?? "http://localhost:3399"
    let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
    web.load(URLRequest(url: URL(string: server + "/login")!))
    for _ in 0..<100 where web.isLoading || web.url == nil { try await Task.sleep(for: .milliseconds(100)) }
    let found = try await web.callAsyncJavaScript("""
      const store = {}
      store.wakeLock = 'wakeLock' in navigator
      store.vibrate = typeof navigator.vibrate
      store.timeline = CSS.supports('animation-timeline: view()')
      store.popover = 'showPopover' in HTMLElement.prototype
      store.transition = 'startViewTransition' in document
      store.agent = navigator.userAgent
      store.url = location.href
      store.secure = isSecureContext
      try { const lock = await navigator.wakeLock.request('screen'); store.lock = String(lock.released) } catch (error) { store.lock = String(error) }
      return JSON.stringify(store)
      """, contentWorld: .page)
    print("PROBE site \(String(describing: found))")
  }

  @Test func picture() throws {
    let image = try #require(ImageRenderer(content: DayView(text: "Fais la séance prévue").frame(width: 170, height: 170)).uiImage?.pngData())
    Attachment.record(image, named: "day-view.png")
  }
}
