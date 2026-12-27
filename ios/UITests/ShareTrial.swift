import XCTest

/// Tried on the live Mac alone: a photograph, then an address, shared into « Dis-moi », once signed in
@MainActor final class ShareTrial: XCTestCase {
  override func setUp() async throws { continueAfterFailure = true }

  func testPhoto() throws {
    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
    photos.launch()
    for name in ["Continue", "Get Started", "Not Now"] where photos.buttons[name].firstMatch.waitForExistence(timeout: 5) {
      photos.buttons[name].firstMatch.tap()
    }
    shot("1-photos", photos)
    let one = photos.images.matching(NSPredicate(format: "label BEGINSWITH[c] 'Photo' OR label BEGINSWITH[c] 'Image'")).firstMatch
    guard one.waitForExistence(timeout: 15) else { return XCTFail("no photograph") }
    one.tap()
    shot("2-one", photos)
    guard photos.buttons["Share"].firstMatch.waitForExistence(timeout: 10) else { return XCTFail("no Share") }
    photos.buttons["Share"].firstMatch.tap()
    try share(from: photos)
  }

  func testAddress() throws {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    safari.launch()
    for name in ["Continue", "Not Now"] where safari.buttons[name].firstMatch.waitForExistence(timeout: 4) { safari.buttons[name].firstMatch.tap() }
    shot("1-safari", safari)
    let bar = safari.textFields.firstMatch
    guard bar.waitForExistence(timeout: 10) else { return XCTFail("no address bar") }
    bar.tap()
    bar.typeText("http://localhost:3399/healthz\n")
    sleep(4)
    shot("2-page", safari)
    let more = safari.buttons.matching(NSPredicate(format: "label IN {'Share', 'More', 'Page Menu'} OR identifier CONTAINS[c] 'share' OR identifier CONTAINS[c] 'more'")).firstMatch
    guard more.waitForExistence(timeout: 10) else { return XCTFail("no menu") }
    more.tap()
    sleep(2)
    shot("3-menu", safari)
    if safari.buttons["Share"].firstMatch.exists { safari.buttons["Share"].firstMatch.tap() }
    try share(from: safari)
  }

  private func share(from app: XCUIApplication) throws {
    sleep(4)
    shot("4-sheet", app)
    let ours = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Dis-moi'")).firstMatch
    if !ours.waitForExistence(timeout: 8) {
      // Further along the row of apps
      app.cells.matching(NSPredicate(format: "label IN {'Messages', 'Mail', 'Reminders'}")).firstMatch.swipeLeft()
      sleep(1)
      shot("5-row", app)
    }
    guard ours.waitForExistence(timeout: 5) else { return XCTFail("not in the sheet") }
    ours.tap()
    sleep(10)
    shot("6-opened", app)
    sleep(8)
    shot("7-later", app)
    let done = app.buttons["Terminé"].firstMatch
    XCTAssert(done.waitForExistence(timeout: 5), "no Terminé")
    if done.exists { done.tap() }
    sleep(3)
    shot("8-closed", app)
  }

  private func shot(_ name: String, _ app: XCUIApplication) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "share-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
    let tree = XCTAttachment(string: app.debugDescription)
    tree.name = "tree-\(name)"
    tree.lifetime = .keepAlways
    add(tree)
  }
}
