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
    // A draft's fields, typed in on its side
    let field = site.textViews["Dis-moi"]
    field.typeText(" et un grand repas")
    let send = site.buttons["Envoyer"]
    if send.isHittable { send.tap() } else { send.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    let change = site.buttons["Modifier"].firstMatch
    if change.waitForExistence(timeout: 20) {
      sleep(1)
      shot("3-drafts")
      change.tap()
      sleep(1)
      for (n, name) in ["Fromage blanc", "Poulet rôti"].enumerated() {
        let quantity = site.textFields["Quantité de \(name)"]
        guard quantity.waitForExistence(timeout: 5) else { print("PROBE side no \(name)"); continue }
        quantity.tap()
        sleep(3)
        shot("4-\(n)")
        print("PROBE side \(name) \(quantity.frame) hittable \(quantity.isHittable) keys from \(app.keyboards.firstMatch.frame) bar \(app.toolbars.firstMatch.frame) sheet's cross \(site.buttons["Fermer"].isHittable)")
        quantity.typeText("5")
        shot("5-\(n)")
      }
    } else { print("PROBE side no draft") }
    XCUIDevice.shared.orientation = .portrait
    sleep(2)
    shot("6-upright")
  }

  private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "side-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
  }
}
