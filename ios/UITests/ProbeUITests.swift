import XCTest

@MainActor
final class ProbeUITests: XCTestCase {
  let app = XCUIApplication()
  let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  func picture(_ name: String) {
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  func words(_ name: String, _ text: String) {
    let note = XCTAttachment(string: text)
    note.name = name
    note.lifetime = .keepAlways
    add(note)
  }

  func launch() {
    app.launchEnvironment["SERVER"] = (ProcessInfo.processInfo.environment["SERVER"] ?? "http://localhost:3399") + "/"
    app.launch()
    let allow = board.buttons["Allow"]
    if allow.waitForExistence(timeout: 4) { allow.tap() }
  }

  func test1Site() {
    launch()
    let field = app.webViews.secureTextFields.firstMatch
    if field.waitForExistence(timeout: 12) {
      field.tap()
      field.typeText((ProcessInfo.processInfo.environment["PASSWORD"] ?? "made-up-only") + "\n")
      XCTAssert(field.waitForNonExistence(timeout: 30))
    }
    sleep(3)
    picture("1-top")
    let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
    middle.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.56)), withVelocity: .slow, thenHoldForDuration: 0.4)
    picture("2-a-little")
    middle.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)), withVelocity: .slow, thenHoldForDuration: 0.4)
    picture("3-more")
    app.swipeUp()
    sleep(2)
    picture("4-down")
    for place in ["Sport", "Santé", "Cap"] {
      let link = app.webViews.links[place].firstMatch
      guard link.waitForExistence(timeout: 5) else { print("PROBE no", place); continue }
      link.tap()
      sleep(3)
      picture("5-\(place)-top")
      app.swipeUp()
      sleep(2)
      picture("6-\(place)-down")
    }
  }

  func test2Widget() throws {
    launch()
    sleep(2)
    words("probe-before", app.staticTexts["probe"].firstMatch.label)
    XCUIDevice.shared.press(.home)
    sleep(2)
    // Apple's own Health is on another page, out of reach
    let icon = try XCTUnwrap(board.icons.matching(identifier: "Health").allElementsBoundByIndex.first { $0.isHittable })
    icon.press(forDuration: 1.6)
    let medium = board.buttons["Medium-sized widget"].firstMatch
    XCTAssert(medium.waitForExistence(timeout: 10))
    medium.tap()
    sleep(4)
    picture("7-placed")
    words("placed-tree", board.debugDescription)
    for (name, cold) in [("cold", true), ("cold again", true), ("warm", false)] {
      if cold { app.terminate() } else { XCUIDevice.shared.press(.home) }
      sleep(2)
      let link = board.buttons["Ranger"].firstMatch
      XCTAssert(link.waitForExistence(timeout: 20))
      link.tap()
      sleep(10)
      picture("9-\(name)")
      print("PROBE link", name, app.state.rawValue, app.staticTexts["came"].firstMatch.label)
    }
  }

  // The site under each light of the hour, its server and its page at the same hour
  static let hours = [("golden", 3401, 17), ("day", 3402, 13), ("night", 3403, 22)]
  static let paths = ["/semaine", "/activities/21480673115", "/sleep", "/races/marathon-des-brumes-2027", "/objectifs", "/repas", "/body", "/settings", "/nulle-part"]
  var page: String { app.staticTexts["probe"].firstMatch.label }

  func shot(_ name: String) {
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot(), quality: .medium)
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  func until(_ seconds: Double, _ held: () -> Bool) -> Double? {
    let start = Date()
    while Date().timeIntervalSince(start) < seconds {
      if held() { return Date().timeIntervalSince(start) }
      usleep(250_000)
    }
    return nil
  }

  func open(_ light: String, _ port: Int, _ hour: Int, paths: [String] = []) {
    var paris = Calendar(identifier: .gregorian)
    paris.timeZone = TimeZone(identifier: "Europe/Paris")!
    let wanted = paris.date(from: DateComponents(year: 2026, month: 12, day: 26, hour: hour))!
    app.terminate()
    app.launchEnvironment = ["SERVER": "http://localhost:\(port)/", "SHIFT": String(Int(wanted.timeIntervalSinceNow * 1000)), "PATHS": paths.joined(separator: ",")]
    app.launch()
    let field = app.webViews.secureTextFields.firstMatch
    if field.waitForExistence(timeout: 12) {
      sleep(1)
      shot("\(light)-login")
      print("PROBE", light, "login", page)
      field.tap()
      field.typeText((ProcessInfo.processInfo.environment["PASSWORD"] ?? "made-up-only") + "\n")
      XCTAssert(field.waitForNonExistence(timeout: 30))
    }
    _ = until(15) { page.hasPrefix("/ complete") }
    sleep(2)
  }

  func see(_ light: String, _ paths: [String]) {
    let (_, port, hour) = Self.hours.first { $0.0 == light }!
    open(light, port, hour, paths: paths)
    print("PROBE", light, page)
    shot("\(light)-home")
    for path in paths {
      app.buttons["next"].firstMatch.tap()
      let took = until(15) { page.hasPrefix("\(path) complete") }
      sleep(path.hasPrefix("/races") || path == "/body" ? 5 : 1)
      print("PROBE", light, took.map { String(format: "%.1f s", $0) } ?? "late", page)
      shot("\(light)\(path.replacingOccurrences(of: "/", with: "-"))")
    }
  }

  func test5Night() { see("night", ["/objectifs", "/repas", "/settings", "/nulle-part", "/activities", "/races/marathon-des-brumes-2027"]) }
  func test6Golden() { see("golden", ["/memoire", "/sleep", "/semaine", "/activities", "/renfo/bibliotheque"]) }

  // A page left open when the light changes, then one that comes back in front
  func test4Live() {
    open("live", 3401, 17)
    print("PROBE live opened", page)
    app.buttons["later"].firstMatch.tap()
    let alone = until(75) { page.contains(" night ") }
    print("PROBE live by itself after", alone ?? -1, page)
    sleep(1)
    shot("live-night")
    app.buttons["morning"].firstMatch.tap()
    XCUIDevice.shared.press(.home)
    sleep(62)
    app.activate()
    let back = until(75) { page.contains(" day ") }
    print("PROBE live back in front after", back ?? -1, page)
    sleep(1)
    shot("live-back")
  }
}
