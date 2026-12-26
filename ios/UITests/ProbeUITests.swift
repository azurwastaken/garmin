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
    let tick = board.buttons["Cocher"].firstMatch
    XCTAssert(tick.waitForExistence(timeout: 20))
    tick.tap()
    sleep(6)
    picture("8-ticked")
    words("ticked-tree", board.debugDescription)
    app.launch()
    sleep(5)
    words("probe-after", app.staticTexts["probe"].firstMatch.label)
    print("PROBE after", app.staticTexts["probe"].firstMatch.label)
  }
}
