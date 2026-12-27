import XCTest

/// Tried on the live Mac alone: « Dis-moi » on an iPhone held on its side
@MainActor final class SideTrial: XCTestCase {
  func testSide() throws {
    let app = XCUIApplication()
    app.launch()
    let site = app.webViews.firstMatch
    let told = ProcessInfo.processInfo.environment, address = app.textFields["Adresse"], password = site.secureTextFields.firstMatch
    if address.waitForExistence(timeout: 3) {
      address.tap()
      address.typeText("\(try XCTUnwrap(told["SERVER"]))\n")
    }
    if !site.buttons["Dis-moi"].waitForExistence(timeout: 6), password.waitForExistence(timeout: 150) {
      password.tap()
      password.typeText("\(try XCTUnwrap(told["PASSWORD"]))\n")
    }
    let yes = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"].firstMatch
    if yes.waitForExistence(timeout: 3) { yes.tap() }
    guard site.buttons["Dis-moi"].waitForExistence(timeout: 60) else { return XCTFail("no Dis-moi") }
    XCUIDevice.shared.orientation = .landscapeLeft
    sleep(2)
    shot("0-day")
    site.buttons["Dis-moi"].tap()
    sleep(3)
    shot("1-open")
    note("open")
    site.textViews["Dis-moi"].typeText("appeler le plombier demain matin")
    sleep(1)
    shot("2-typed")
    note("typed")
    let field = site.textViews["Dis-moi"], send = site.buttons["Envoyer"], board = app.keyboards.firstMatch
    print("PROBE side field \(field.frame) send \(send.frame) keys \(board.frame) bar \(app.toolbars.firstMatch.exists ? "\(app.toolbars.firstMatch.frame)" : "none") phone \(app.frame)")
    // More lines than fit, and sent from under them
    field.typeText(", puis passer au garage pour les freins, racheter du café et du pain, et noter un grand repas")
    sleep(1)
    shot("3-long")
    note("long")
    print("PROBE side long field \(field.frame) send \(send.frame) keys \(board.frame)")
    send.tap()
    let change = site.buttons["Modifier"].firstMatch
    if change.waitForExistence(timeout: 20) {
      sleep(1)
      shot("4-drafts")
      change.tap()
      sleep(1)
      for (n, name) in ["Fromage blanc", "Poulet rôti"].enumerated() {
        let quantity = site.textFields["Quantité de \(name)"]
        guard quantity.waitForExistence(timeout: 5) else { print("PROBE side no \(name)"); continue }
        quantity.tap()
        sleep(3)
        shot("5-\(n)")
        note(name)
        print("PROBE side \(name) \(quantity.frame) keys \(board.frame) bar \(app.toolbars.firstMatch.exists ? "\(app.toolbars.firstMatch.frame)" : "none")")
        quantity.typeText("5")
        sleep(1)
        shot("6-\(n)")
      }
    } else { print("PROBE side no draft") }
    XCUIDevice.shared.orientation = .portrait
    sleep(2)
    shot("7-upright")
  }

  /// What the page noted since the last time (App/WebController.swift, here alone)
  private func note(_ step: String) {
    let log = XCUIApplication().webViews.firstMatch.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'LOG'")).firstMatch
    guard log.waitForExistence(timeout: 5) else { return print("PROBE side \(step): no log") }
    let lines = log.label.components(separatedBy: " | ")
    for line in lines.dropFirst(read) { print("PROBE side \(step) \(line)") }
    read = lines.count
  }
  private var read = 0

  private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "side-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
  }
}
