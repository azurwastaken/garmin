import XCTest

/// Tried on the live Mac alone: a photograph, then an address, shared into « Dis-moi », once signed in
@MainActor final class ShareTrial: XCTestCase {
  override func setUp() async throws { continueAfterFailure = true }

  func testPhoto() throws {
    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
    photos.launch()
    for name in ["Continue", "Get Started", "Not Now"] where photos.buttons[name].firstMatch.waitForExistence(timeout: 4) {
      photos.buttons[name].firstMatch.tap()
    }
    let one = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '")).firstMatch
    guard one.waitForExistence(timeout: 15) else { return XCTFail("no photograph") }
    for _ in 0..<3 where !photos.buttons["Share"].firstMatch.exists {
      one.tap()
      _ = photos.buttons["Share"].firstMatch.waitForExistence(timeout: 5)
    }
    shot("2-one", photos)
    guard photos.buttons["Share"].firstMatch.exists else { return XCTFail("no Share") }
    photos.buttons["Share"].firstMatch.tap()
    share(from: photos)
  }

  func testAddress() throws {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    safari.launch()
    for name in ["Continue", "Not Now"] where safari.buttons[name].firstMatch.waitForExistence(timeout: 3) { safari.buttons[name].firstMatch.tap() }
    let bar = safari.textFields.firstMatch
    guard bar.waitForExistence(timeout: 10) else { return XCTFail("no address bar") }
    bar.tap()
    bar.typeText("http://localhost:3399/healthz\n")
    sleep(3)
    let more = safari.buttons["MoreMenuButton"].firstMatch
    guard more.waitForExistence(timeout: 10) else { return XCTFail("no menu") }
    // The first tap may only close the tip shown over it
    for _ in 0..<3 where !safari.buttons["Share"].firstMatch.exists {
      more.tap()
      _ = safari.buttons["Share"].firstMatch.waitForExistence(timeout: 4)
    }
    shot("3-menu", safari)
    guard safari.buttons["Share"].firstMatch.exists else { return XCTFail("no Share") }
    safari.buttons["Share"].firstMatch.tap()
    share(from: safari)
  }

  private func share(from app: XCUIApplication) {
    let ours = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Dis-moi' OR label == 'Health'")).firstMatch
    _ = ours.waitForExistence(timeout: 12)
    shot("4-sheet", app)
    guard ours.exists else { return XCTFail("not in the sheet") }
    ours.tap()
    let done = app.buttons["Terminé"].firstMatch
    _ = done.waitForExistence(timeout: 20)
    shot("6-opened", app)
    sleep(8)
    shot("7-later", app)
    XCTAssert(done.exists, "no Terminé")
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
