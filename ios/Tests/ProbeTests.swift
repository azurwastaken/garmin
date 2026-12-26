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

  // « Dis-moi » in the site itself: what the script answers for each content, and what is in the box
  @Test func say() async throws {
    let server = ProcessInfo.processInfo.environment["SERVER"] ?? "http://localhost:3399"
    let source = try String(contentsOf: #require(Bundle.main.url(forResource: "say", withExtension: "js")), encoding: .utf8)
    let photo = try #require(UIImage(named: "noon-square.webp")?.jpegData(compressionQuality: 0.8)).base64EncodedString()
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    let settings = WKWebViewConfiguration()
    settings.websiteDataStore = .nonPersistent()
    let web = WKWebView(frame: window.bounds, configuration: settings)
    window.addSubview(web)
    window.makeKeyAndVisible()
    func loaded() async throws {
      try await Task.sleep(for: .milliseconds(200))
      for _ in 0..<150 where web.isLoading || web.url == nil { try await Task.sleep(for: .milliseconds(20)) }
    }
    func give(_ words: String?, _ photo: String?) async throws -> Any? {
      try await web.callAsyncJavaScript(source + "\nreturn await say(words, photo)", arguments: ["words": words ?? NSNull(), "photo": photo ?? NSNull()], contentWorld: .defaultClient)
    }
    web.load(URLRequest(url: URL(string: server + "/")!))
    try await loaded()
    print("PROBE say at \(web.url?.path ?? "?")", try await give("rien", nil) ?? "nil")
    _ = try await web.callAsyncJavaScript("document.querySelector('input[name=password]').value = word; document.querySelector('form').submit()", arguments: ["word": ProcessInfo.processInfo.environment["PASSWORD"] ?? "made-up-only"], contentWorld: .page)
    try await loaded()
    let contents: [(String, String?, String?)] = [("nothing", nil, nil), ("words", "rappeler le garage lundi matin", nil), ("photo", nil, photo), ("both", "au dîner", photo)]
    for (name, words, picture) in contents {
      web.load(URLRequest(url: URL(string: server + "/")!))
      try await loaded()
      let start = ContinuousClock.now
      let answer = try await give(words, picture)
      let took = ContinuousClock.now - start
      try await Task.sleep(for: .milliseconds(900))
      let state = try await web.callAsyncJavaScript("const b = document.querySelector('#say'); return JSON.stringify({ open: b.matches(':popover-open'), value: b.querySelector('.say-field')?.value, send: b.querySelector('.say-send')?.disabled === false, img: b.querySelector('.say-photo img') !== null, files: b.querySelector('#say-file')?.files.length ?? null })", contentWorld: .page)
      print("PROBE say \(name) \(String(describing: answer)) in \(took) \(String(describing: state))")
      Attachment.record(try await web.takeSnapshot(configuration: nil), named: "say-\(name)")
    }
  }

  @Test func picture() throws {
    let image = try #require(ImageRenderer(content: DayView(text: "Fais la séance prévue").frame(width: 170, height: 170)).uiImage)
    Attachment.record(image, named: "day-view")
  }
}
