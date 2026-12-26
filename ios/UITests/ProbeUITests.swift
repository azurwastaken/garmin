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
    if allow.waitForExistence(timeout: 15) { allow.tap() }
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
    picture("6-board")
    icon.press(forDuration: 1.6)
    sleep(2)
    picture("7-menu")
    words("menu-tree", board.debugDescription)
    XCUIDevice.shared.press(.home)
    sleep(1)
    XCUIDevice.shared.press(.home)
    sleep(1)
    // The other way, by the gallery
    board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.5)
    sleep(2)
    picture("8-edit")
    words("edit-tree", board.debugDescription)
    let edit = board.buttons["Edit"].firstMatch
    if edit.exists { edit.tap(); sleep(1); picture("9-edit-menu"); words("edit-menu-tree", board.debugDescription) }
    let gallery = board.buttons["Add Widget"].firstMatch
    if gallery.exists { gallery.tap(); sleep(3); picture("10-gallery"); words("gallery-tree", board.debugDescription) }
    let search = board.searchFields.firstMatch
    if search.exists {
      search.tap()
      search.typeText("Health")
      sleep(3)
      picture("11-search")
      words("search-tree", board.debugDescription)
    }
  }
}
