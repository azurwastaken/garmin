import XCTest

/// Tried on the live Mac alone: « Dis-moi » as the keyboard comes, timed, then the fields of a draft
@MainActor final class KeyboardTrial: XCTestCase {
  private let app = XCUIApplication()
  private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private var site: XCUIElement { app.webViews.firstMatch }
  private var variant = ""
  private var read = 0

  override func setUp() async throws { continueAfterFailure = true }

  /// What the site does alone, in Safari as here
  func testPage() throws { try keyboard("page") }
  /// The same, told by the app of the keyboard's height before it rises
  func testEarly() throws { try keyboard("early") }

  private func keyboard(_ variant: String) throws {
    self.variant = variant
    app.launchEnvironment["VARIANT"] = variant
    app.launch()
    try signInIfAsked()
    guard site.buttons["Dis-moi"].waitForExistence(timeout: 90) else { return XCTFail("no Dis-moi") }
    sleep(2)
    shot("0-before")
    site.buttons["Dis-moi"].tap()
    sleep(4)
    shot("1-open")
    told("open")
    site.textViews["Dis-moi"].typeText("un grand repas")
    shot("2-typed")
    told("typed")
    let head = site.buttons["Fermer"].coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: -120, dy: 0))
    head.press(forDuration: 0.05, thenDragTo: head.withOffset(CGVector(dx: 0, dy: -90)))
    sleep(2)
    shot("3-dragged")
    told("dragged")
    site.buttons["Fermer"].tap()
    sleep(2)
    shot("4-closed")
    told("closed")
    site.buttons["Dis-moi"].tap()
    sleep(3)
    site.buttons["Envoyer"].tap()
    let change = site.buttons["Modifier"].firstMatch
    guard change.waitForExistence(timeout: 20) else { return XCTFail("no draft") }
    change.tap()
    sleep(1)
    shot("5-draft")
    told("draft")
    // Its day and its meal: a picker and a menu, no keyboard
    let first = site.textFields["Quantité de Poulet rôti"]
    for (name, up) in [("day", 62.0), ("meal", 147.0)] where first.isHittable {
      first.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: -120, dy: -up)).tap()
      sleep(2)
      shot("5-\(name)")
      told(name)
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.135)).tap()
      sleep(1)
    }
    let low = site.textFields["Quantité de Fromage blanc"]
    guard low.waitForExistence(timeout: 5) else { return XCTFail("no quantity") }
    low.tap()
    sleep(3)
    shot("6-low")
    told("low")
    let high = site.textFields["Quantité de Riz"]
    print("PROBE \(variant) the low one \(low.isHittable), the next \(high.isHittable), the cross \(site.buttons["Fermer"].isHittable)")
    if high.isHittable { high.tap() }
    sleep(3)
    shot("7-next")
    told("next")
    print("PROBE \(variant) bars \(app.toolbars.buttons.allElementsBoundByIndex.map(\.label)) keys \(app.keyboards.buttons.allElementsBoundByIndex.map(\.label).prefix(20))")
    for name in ["Suivant", "Next"] where app.buttons[name].firstMatch.exists {
      app.buttons[name].firstMatch.tap()
      sleep(3)
      shot("8-arrow")
      told("arrow")
      break
    }
    // The unit beside a quantity is its label: touched with the keyboard up, then with none
    beside(high).tap()
    sleep(3)
    shot("9-unit-next")
    told("unit-next")
    down()
    beside(low).tap()
    sleep(3)
    shot("10-unit")
    told("unit")
    down()
    // The words over a field
    let changes = site.buttons.matching(NSPredicate(format: "label == 'Modifier'"))
    changes.element(boundBy: changes.count - 1).tap()
    sleep(1)
    let thing = site.textFields["À retenir"]
    if thing.waitForExistence(timeout: 5) {
      print("PROBE \(variant) the words' field \(thing.frame) hittable \(thing.isHittable)")
      thing.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 24, dy: -10)).tap()
      sleep(3)
      shot("11-label")
      told("label")
      down()
    } else { print("PROBE \(variant) no words' field") }
    XCTFail("done, failed for its film to be kept")
  }

  /// Just right of a quantity: its unit
  private func beside(_ field: XCUIElement) -> XCUICoordinate {
    field.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)).withOffset(CGVector(dx: 9, dy: 0))
  }

  /// The keyboard put away by its own button
  private func down() {
    for name in ["OK", "Done", "Terminé", "Fermé", "selected"] where app.toolbars.buttons[name].firstMatch.exists {
      app.toolbars.buttons[name].firstMatch.tap()
      break
    }
    sleep(2)
    print("PROBE \(variant) keyboard still up \(app.keyboards.firstMatch.exists) bars \(app.toolbars.buttons.allElementsBoundByIndex.map(\.label))")
    told("down")
  }

  private func signInIfAsked() throws {
    let told = ProcessInfo.processInfo.environment
    let address = app.textFields["Adresse"]
    if address.waitForExistence(timeout: 3) {
      address.tap()
      address.typeText("\(try XCTUnwrap(told["SERVER"]))\n")
    }
    let password = site.secureTextFields.firstMatch
    if !site.buttons["Dis-moi"].waitForExistence(timeout: 6), password.waitForExistence(timeout: 150) {
      password.tap()
      password.typeText("\(try XCTUnwrap(told["PASSWORD"]))\n")
    }
    let yes = board.buttons["Allow"].firstMatch
    if yes.waitForExistence(timeout: 2) { yes.tap() }
  }

  /// What the page noted since the last time (App/WebController.swift, here alone)
  private func told(_ step: String) {
    let log = site.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'LOG'")).firstMatch
    guard log.waitForExistence(timeout: 5) else { return print("PROBE \(variant) \(step): no log") }
    let lines = log.label.components(separatedBy: " | ")
    for line in lines.dropFirst(read) { print("PROBE \(variant) \(step) \(line)") }
    read = lines.count
  }

  private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = "\(variant)-\(name)"
    picture.lifetime = .keepAlways
    add(picture)
  }
}
