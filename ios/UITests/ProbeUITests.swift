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
}
