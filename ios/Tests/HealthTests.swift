import SafariServices
import SwiftUI
import Testing
import UIKit
import UserNotifications
import WebKit
import WidgetKit

@testable import Health
@testable import HealthCore

/// Run inside the app on a simulated iPhone, beside a server over made-up data (test/invented.ts): its
/// address is SERVER, its password PASSWORD
@Suite("The app beside its server", .serialized)
@MainActor struct HealthTests {
  let server: Server
  let window: UIWindow

  init() async throws {
    server = try #require(Self.told("SERVER").flatMap(Server.init(typed:)))
    var front: UIWindowScene?
    try await until("the app is in front") {
      front = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
      return front != nil
    }
    let scene = try #require(front)
    // The app's own screen out of the way: it keeps the same Keychain, and plans the same notifications
    Door.shared.opens = nil
    (scene.delegate as? SceneDelegate)?.window?.rootViewController = UIViewController()
    Vault.keep(nil)
    window = UIWindow(windowScene: scene)
  }

  private static func told(_ name: String) -> String? { ProcessInfo.processInfo.environment[name] }

  // MARK: The session

  @Test("the Keychain keeps the last session, whatever is said later of an older one")
  func keeps() async throws {
    let (old, new) = (try await login(), try await login())
    #expect(try Vault.access() == nil)
    Vault.keep(.signedIn(old))
    #expect(try Vault.access() == .signedIn(old))
    Vault.keep(.signedIn(new))
    Vault.signOut(old)
    #expect(try Vault.access() == .signedIn(new))
    Vault.signOut(new)
    #expect(try Vault.access() == .signedOut(server))
  }

  @Test("a dated thing rings at its hour of Paris, and no more once signed out")
  func reminds() async throws {
    // Allowed without the question a test cannot answer
    let center = UNUserNotificationCenter.current()
    try #require(try await center.requestAuthorization(options: [.alert, .sound, .provisional]))
    try await signIn()
    await Round.run(at: .now)
    let dentist = try #require(await center.pendingNotificationRequests().first { $0.content.body == "Dentiste" })
    let at = try #require((dentist.trigger as? UNCalendarNotificationTrigger)?.dateComponents)
    #expect(at.hour == 14 && at.minute == 0 && at.timeZone?.identifier == "Europe/Paris")
    #expect(dentist.content.categoryIdentifier == Reminding.category)
    Vault.keep(nil)
    await Round.run(at: .now)
    #expect(await center.pendingNotificationRequests().isEmpty)
  }

  @Test("signed out elsewhere, the page asks for the password")
  func follows() async throws {
    let old = try await signIn()
    let (site, web) = try open(.page(.home))
    try await until("the home is shown") { await web.shows("/") }
    Vault.signOut(old)
    site.follow()
    try await until("the login is shown") { await web.shows("/login") }
  }

  @Test("signed in again elsewhere, the site comes back under the new session", arguments: [false, true])
  func returns(fromTheLogin: Bool) async throws {
    let old = try await signIn()
    let (site, web) = try open(.page(.home))
    try await until("the home is shown") { await web.shows("/") }
    try await logout(old)
    if fromTheLogin {
      web.reload()
      try await until("the page has signed out") { try Vault.access() == .signedOut(server) }
      #expect(web.url?.path() == "/login")
    }
    let new = try await signIn()
    try await web.mark()
    site.follow()
    try await until("the home is shown again") { await web.shows("/", new: true) }
    #expect(await web.session() == new.cookie?.value)
  }

  @Test("a widget's page is asked for under a session kept since")
  func enters() async throws {
    let old = try await signIn()
    let (site, web) = try open(.page(.home))
    try await until("the home is shown") { await web.shows("/") }
    try await logout(old)
    let new = try await signIn()
    site.enter(.page(.memory))
    try await until("the memory is shown") { await web.shows("/memoire") }
    #expect(try Vault.access() == .signedIn(new))
  }

  @Test("a page refused under the old session leaves the one kept meanwhile")
  func overtakes() async throws {
    let old = try await signIn()
    var said = 0
    let (site, web) = try open(.page(.home)) { said += 1 }
    try await until("the home is shown") { await web.shows("/") }
    try await logout(old)
    let new = try await login()
    site.enter(.page(.memory))
    try await until("the memory is on its way") { web.isLoading }
    Vault.keep(.signedIn(new))
    try await until("the page has signed out") { said == 1 }
    #expect(web.url?.path() == "/login")
    #expect(try Vault.access() == .signedIn(new))
    site.follow()
    try await until("the memory is shown") { await web.shows("/memoire") }
  }

  // MARK: The ways in

  @Test("of two pages asked for in the same turn, the last is shown")
  func opensTheLast() async throws {
    try await signIn()
    let (site, web) = try open(.page(.home))
    site.enter(.page(.memory))
    try await until("the memory is shown") { await web.shows("/memoire") }
  }

  @Test("another site opens over this one, and closes when the app is entered again")
  func closesAnotherSite() async throws {
    try await signIn()
    let (site, web) = try open(.page(.home))
    try await until("the home is shown") { await web.shows("/") }
    try await web.run("""
      const link = Object.assign(document.createElement('a'), { href: 'https://health.invalid/', target: '_blank' })
      document.body.append(link)
      link.click()
      """)
    try await until("the other site is over this one") {
      (site.presentedViewController as? SFSafariViewController)?.isBeingPresented == false
    }
    site.enter(.page(.memory))
    try await until("the memory is shown") { await web.shows("/memoire") }
    #expect(site.presentedViewController == nil)
  }

  // MARK: « Dis-moi »

  @Test("« Dis-moi » opens with what it is given, once", arguments: [false, true], [false, true])
  func says(words: Bool, photo: Bool) async throws {
    let words = words ? "au dîner" : nil
    let photo = try photo ? #require(UIImage(named: "noon-square.webp")?.jpegData(compressionQuality: 0.5)) : nil
    try await signIn()
    let (site, web) = try open(.say(Say(words: words, photo: photo)))
    try await until("the box holds it") { await web.says(words ?? "", photos: photo == nil ? 0 : 1) }
    // Taken by the page, it is not given again to a box closed since
    try await Task.sleep(for: .milliseconds(500))
    try await web.run("document.querySelector('#say').hidePopover()")
    site.returned()
    try await Task.sleep(for: .milliseconds(500))
    #expect(await !web.holds("document.querySelector('#say:popover-open')"))
  }

  @Test("an answer on screen gives way to the next words")
  func saysAgain() async throws {
    try await signIn()
    let (site, web) = try open(.say(Say(words: "je peux courir ce soir ?")))
    try await until("the question can be sent") { await web.holds("document.querySelector('.say-send:enabled')") }
    try await web.run("document.querySelector('.say-send').click()")
    try await until("it is answered") { await web.holds("document.querySelector('#say[data-state=Answered]')") }
    site.enter(.say(Say(words: "au dîner")))
    try await until("the box holds the next words") { await web.says("au dîner", photos: 0) }
  }

  @Test("words given to a page signed out since are in the box of the next one")
  func saysToTheNextPage() async throws {
    let old = try await signIn()
    let (site, web) = try open(.page(.home))
    try await until("the home is shown") { await web.shows("/") }
    try await logout(old)
    try await signIn()
    try await web.mark()
    site.enter(.say(Say(words: "au dîner")))
    try await until("the next page's box holds them") {
      guard await web.shows("/", new: true) else { return false }
      return await web.says("au dîner", photos: 0)
    }
  }

  // MARK: The widget

  @Test("the widget is drawn under each light, with the site's own typefaces", arguments: [Sky.dawn, .noon, .night])
  func draws(_ sky: Sky) throws {
    let picture = try #require(UIImage(named: "\(sky.rawValue)-square.webp"))
    #expect(picture.reduced(by: 0.5).cgImage?.width == picture.cgImage.map { $0.width / 2 })
    for name in ["Newsreader-Regular", "Newsreader-Medium", "Archivo-Regular", "Archivo-SemiBold"] {
      #expect(UIFont(name: name, size: 12) != nil)
    }
    // Before 05:00 the day is still the evening before's, whose words are to go to sleep
    let begins = Paris.instant(Paris.day(of: .now), "05:00")!
    let date = try #require((0..<96).lazy.map { begins.addingTimeInterval(Double($0) * 900) }.first { Sky(at: $0) == sky })
    let day = Paris.day(of: date)
    let things = [
      Thing(id: "1", text: "Rappeler le garage", due: Due(day: "2026-12-01", clock: nil)),
      Thing(id: "2", text: "Sortir le poulet", due: Due(day: day, clock: "19:00")),
    ]
    // A painful day's, as long as the server's get (src/morning/decision.ts)
    let long =
      "Footing : fais la séance prévue en facile, arrête si la douleur dépasse 3 sur 10 · Renfo B, Hanches et chaîne postérieure : version allégée, 2 séries, sans Nordic curl excentrique ni Fente bulgare (leurs régressions à la place)"
    for (name, words, family, width) in [
      ("small", "Fais les séances prévues", WidgetFamily.systemSmall, 170.0), ("medium", "Fais les séances prévues", .systemMedium, 364),
      ("long", long, .systemSmall, 158),
    ] {
      let morning = Morning(
        day: day, decision: Decision(text: words), sleep: Sleep(tonight: nil, sentence: ""), today: Planned(sessions: []), status: nil,
        pains: [])
      let weather = Forecast(hourly: .init(time: [date.timeIntervalSince1970], degrees: [7], code: [sky == .noon ? 61 : 1]))
      let visit = Visit(at: date, morning: morning, things: things, races: [], weather: weather)
      let moment = Moment(.read(visit), at: date)
      let widget = DayView(moment, family).padding(16)
        .frame(width: width, height: min(width, 170)).background { Landscape(sky, dimmed: moment.glance.long) }
        .clipShape(.rect(cornerRadius: 24))
      let renderer = ImageRenderer(content: widget)
      renderer.scale = 3
      Attachment.record(try #require(renderer.uiImage), named: "widget-\(sky.rawValue)-\(name)")
    }
  }

  // MARK: What the tests do

  /// Someone signs in, from anywhere: the session of the login's answer, which is a redirection
  private func login() async throws -> Session {
    let password = try #require(Self.told("PASSWORD"))
    let answer = try await post("/auth/login", "password=\(password)")
    let fields = try #require(answer.allHeaderFields as? [String: String])
    let home = server.at("/")
    let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: home)
    return try #require(Access(server, page: home, cookies: cookies).session)
  }

  /// The same on this phone: the Keychain has it
  @discardableResult private func signIn() async throws -> Session {
    let session = try await login()
    Vault.keep(.signedIn(session))
    return session
  }

  /// Every session so far refused from now on
  private func logout(_ session: Session) async throws {
    _ = try await post("/auth/logout", "", as: session)
  }

  private func post(_ path: String, _ form: String, as session: Session? = nil) async throws -> HTTPURLResponse {
    var request = URLRequest(url: server.at(path))
    request.httpMethod = "POST"
    request.httpBody = Data(form.utf8)
    request.httpShouldHandleCookies = false
    if let cookie = session?.cookie { request.allHTTPHeaderFields = HTTPCookie.requestHeaderFields(with: [cookie]) }
    let answer = try #require(try await overNetwork(request).1 as? HTTPURLResponse)
    try #require(answer.statusCode == 303)
    return answer
  }

  /// The site on the screen, and its web view
  private func open(_ entrance: Entrance, changed: @escaping () -> Void = {}) throws -> (WebController, WKWebView) {
    let site = WebController(server, entering: entrance, changed: changed, changeAddress: {})
    window.rootViewController = site
    window.makeKeyAndVisible()
    return (site, try #require(site.view.subviews.lazy.compactMap { $0 as? WKWebView }.first))
  }
}

/// Thirty seconds at most for something to come: a machine shared by others is slow at times
@MainActor private func until(
  _ what: Comment, at place: SourceLocation = #_sourceLocation, _ came: () async throws -> Bool
) async throws {
  let end = ContinuousClock.now + .seconds(30)
  while try await !came() {
    try #require(ContinuousClock.now < end, what, sourceLocation: place)
    try await Task.sleep(for: .milliseconds(10))
  }
}

extension WKWebView {
  /// Whether something is true in the page, or there: never while a page gives way to the next
  fileprivate func holds(_ expression: String) async -> Bool {
    (try? await evaluateJavaScript("Boolean(\(expression))")) as? Bool ?? false
  }

  fileprivate func run(_ script: String) async throws {
    _ = try await callAsyncJavaScript("\(script)\nreturn true", contentWorld: .page)
  }

  /// This page is not the next one
  fileprivate func mark() async throws { try await run("window.before = true") }

  /// A place's page, whole; `new`: another than the one marked
  fileprivate func shows(_ path: String, new: Bool = false) async -> Bool {
    guard !isLoading, url?.path() == path else { return false }
    return await holds("document.readyState === 'complete' && !(\(new) && window.before)")
  }

  /// What the open box of « Dis-moi » holds
  fileprivate func says(_ words: String, photos: Int) async -> Bool {
    await holds("""
      document.querySelector('#say:popover-open .say-field')?.value === '\(words)'
        && document.querySelectorAll('#say .say-photo img').length === \(photos)
      """)
  }

  fileprivate func session() async -> String? {
    await configuration.websiteDataStore.httpCookieStore.allCookies().first { $0.name == Session.name }?.value
  }
}
