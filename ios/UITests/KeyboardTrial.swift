import XCTest

/// Tried on the live Mac alone: « Dis-moi » as the keyboard comes, timed, then a field low in a draft
@MainActor final class KeyboardTrial: XCTestCase {
  private let app = XCUIApplication()
  private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private var site: XCUIElement { app.webViews.firstMatch }

  override func setUp() async throws { continueAfterFailure = true }

  func testKeyboard() throws {
    for variant in ["page", "early"] {
      app.launchEnvironment["VARIANT"] = variant
      app.launch()
      try signInIfAsked()
      guard site.buttons["Dis-moi"].waitForExistence(timeout: 30) else { return XCTFail("no Dis-moi") }
      sleep(2)
      shot("\(variant)-0-before")
      site.buttons["Dis-moi"].tap()
      sleep(4)
      shot("\(variant)-1-open")
      told(variant)
      let field = site.textViews["Dis-moi"]
      field.typeText("un grand repas")
      shot("\(variant)-2-typed")
      if variant == "early" { break }
      site.buttons["Fermer"].tap()
      sleep(2)
      shot("\(variant)-3-closed")
    }
    site.buttons["Envoyer"].tap()
    let change = site.buttons["Modifier"].firstMatch
    guard change.waitForExistence(timeout: 20) else { return XCTFail("no draft") }
    shot("draft-0")
    change.tap()
    sleep(1)
    shot("draft-1-changing")
    let low = site.textFields["Quantité de Fromage blanc"]
    guard low.waitForExistence(timeout: 5) else { return XCTFail("no quantity") }
    low.tap()
    sleep(3)
    shot("draft-2-low")
    XCTAssert(low.isHittable, "the low field is out of sight")
    let high = site.textFields["Quantité de Riz"]
    if high.exists, high.isHittable { high.tap() }
    sleep(3)
    shot("draft-3-next")
    XCTAssert(high.isHittable, "the next field is out of sight")
    XCTAssert(site.buttons["Fermer"].isHittable, "the cross is out of sight")
  }

  private func signInIfAsked() throws {
    let told = ProcessInfo.processInfo.environment
    let address = app.textFields["Adresse"]
    if address.waitForExistence(timeout: 3) {
      address.tap()
      address.typeText("\(try XCTUnwrap(told["SERVER"]))\n")
    }
    let password = site.secureTextFields.firstMatch
    if !site.buttons["Dis-moi"].waitForExistence(timeout: 6), password.waitForExistence(timeout: 20) {
      password.tap()
      password.typeText("\(try XCTUnwrap(told["PASSWORD"]))\n")
    }
    let yes = board.buttons["Allow"].firstMatch
    if yes.waitForExistence(timeout: 2) { yes.tap() }
  }

  /// What the page noted while the keyboard came (App/WebController.swift, here alone)
  private func told(_ variant: String) {
    let log = site.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'LOG'")).firstMatch
    guard log.waitForExistence(timeout: 5) else { return print("PROBE \(variant): no log") }
    for line in log.label.components(separatedBy: " | ") { print("PROBE \(variant) \(line)") }
  }

  private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "keys-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
  }
}
