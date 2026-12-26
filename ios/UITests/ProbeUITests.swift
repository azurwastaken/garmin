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
    XCTAssert(field.waitForExistence(timeout: 40))
    picture("1-login")
    field.tap()
    sleep(2)
    picture("2-keyboard")
    field.typeText((ProcessInfo.processInfo.environment["PASSWORD"] ?? "made-up-only") + "\n")
    XCTAssert(field.waitForNonExistence(timeout: 30))
    sleep(4)
    picture("3-home")
    words("home-tree", app.debugDescription)
    app.swipeUp()
    sleep(2)
    picture("4-home-down")
    app.swipeDown()
    sleep(1)
    picture("5-home-up")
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
    for (name, cold) in [("cold", true), ("warm", false)] {
      if cold { app.terminate() } else { XCUIDevice.shared.press(.home) }
      sleep(2)
      let link = board.descendants(matching: .any).matching(NSPredicate(format: "label == 'Ranger'")).allElementsBoundByIndex
      print("PROBE links", name, link.map { "\($0.elementType.rawValue) \($0.isHittable)" })
      try XCTUnwrap(link.first { $0.isHittable }).tap()
      sleep(6)
      picture("9-\(name)")
      print("PROBE link", name, app.state.rawValue, app.staticTexts["probe"].firstMatch.label)
    }
  }
}
