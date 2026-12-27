import XCTest

/// Tried on the live Mac alone: « Dis-moi » on an iPhone held on its side
@MainActor final class SideTrial: XCTestCase {
  func testSide() {
    let app = XCUIApplication()
    app.launch()
    let site = app.webViews.firstMatch
    guard site.buttons["Dis-moi"].waitForExistence(timeout: 30) else { return XCTFail("no Dis-moi") }
    XCUIDevice.shared.orientation = .landscapeLeft
    sleep(2)
    shot("0-day")
    site.buttons["Dis-moi"].tap()
    sleep(3)
    shot("1-open")
    site.textViews["Dis-moi"].typeText("appeler le plombier demain matin")
    sleep(1)
    shot("2-typed")
    print("PROBE side send \(site.buttons["Envoyer"].isHittable) close \(site.buttons["Fermer"].isHittable) field \(site.textViews["Dis-moi"].isHittable)")
    XCUIDevice.shared.orientation = .portrait
    sleep(2)
    shot("3-upright")
  }

  private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "side-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
  }
}
