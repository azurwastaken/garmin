import XCTest

/// Tried on the live Mac alone: a photograph shared from Photos into « Dis-moi », once signed in
@MainActor final class ShareTrial: XCTestCase {
  private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  override func setUp() async throws { continueAfterFailure = true }

  func testPhoto() throws {
    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
    photos.launch()
    // What is new in Photos comes late on a phone as new
    for (name, wait) in [("Continue", 25), ("Get Started", 3), ("Not Now", 3)] where photos.buttons[name].firstMatch.waitForExistence(timeout: TimeInterval(wait)) {
      photos.buttons[name].firstMatch.tap()
    }
    // Its own question, for its own notifications
    for _ in 0..<5 {
      let no = board.buttons["Don’t Allow"].firstMatch
      guard no.waitForExistence(timeout: 4) else { break }
      no.tap()
      sleep(2)
    }
    shot("1-photos", photos)
    let one = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '")).firstMatch
    guard one.waitForExistence(timeout: 15) else { return XCTFail("no photograph") }
    one.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    sleep(3)
    shot("2-one", photos)
    let share = photos.buttons.matching(NSPredicate(format: "label == 'Share' OR identifier CONTAINS[c] 'share'")).firstMatch
    guard share.waitForExistence(timeout: 10) else { return XCTFail("no Share") }
    share.tap()
    let ours = photos.descendants(matching: .any).matching(NSPredicate(format: "label == 'Dis-moi' OR label == 'Health'")).firstMatch
    _ = ours.waitForExistence(timeout: 15)
    shot("4-sheet", photos)
    guard ours.exists else { return XCTFail("not in the sheet") }
    ours.tap()
    let done = photos.buttons["Terminé"].firstMatch
    _ = done.waitForExistence(timeout: 20)
    shot("6-opened", photos)
    sleep(10)
    shot("7-later", photos)
    XCTAssert(done.exists, "no Terminé")
    if done.exists { done.tap() }
    sleep(3)
    shot("8-closed", photos)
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
