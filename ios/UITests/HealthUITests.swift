import XCTest

/// The app used by hand on a simulated iPhone, from its first opening, beside a server over made-up
/// data (test/invented.ts): its address is SERVER, its password PASSWORD. A picture at each step.
@MainActor final class HealthUITests: XCTestCase {
  private let app = XCUIApplication()
  private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private var site: XCUIElement { app.webViews.firstMatch }

  override func setUp() async throws { continueAfterFailure = false }

  func testFirstDay() throws {
    try signIn()
    openPlaces()
    saySomething()
    confirm()
    try tickOnTheWidget()
  }

  private func signIn() throws {
    app.launch()
    let told = ProcessInfo.processInfo.environment
    let address = there(app.textFields["Adresse"])
    picture("address")
    address.tap()
    address.typeText("\(try XCTUnwrap(told["SERVER"]))\n")
    let password = there(site.secureTextFields.firstMatch)
    picture("login")
    password.tap()
    password.typeText("\(try XCTUnwrap(told["PASSWORD"]))\n")
    // One thing rings tomorrow: the app asks to notify
    there(board.buttons["Allow"]).tap()
    there(site.staticTexts["À retenir"])
    picture("day")
  }

  private func openPlaces() {
    for (place, title) in [("Sport", "Cette semaine"), ("Repas", "Repas"), ("Santé", "Sommeil"), ("Cap", "Objectifs"), ("Jour", "À retenir")] {
      site.links[place].tap()
      there(site.staticTexts[title])
      picture("place-\(place)")
    }
  }

  /// Claude fails on it here, and the words are kept all the same
  private func saySomething() {
    let behind = site.staticTexts["À retenir"], place = behind.frame
    site.buttons["Dis-moi"].tap()
    let field = there(site.textViews["Dis-moi"])
    field.tap()
    there(app.keyboards.firstMatch)
    // The sheet stands on the keyboard, its top in sight, and iOS has not pushed the page behind
    XCTAssert(site.buttons["Fermer"].isHittable)
    XCTAssertEqual(behind.frame, place)
    picture("say-open")
    field.typeText("appeler le plombier")
    picture("say")
    site.buttons["Envoyer"].tap()
    let keep = there(site.buttons["Garder tel quel dans la mémoire"])
    picture("say-failed")
    keep.tap()
    there(site.links["Mémoire"]).tap()
    there(site.staticTexts["appeler le plombier"])
    picture("memory")
  }

  /// The page's own question, asked by the phone
  private func confirm() {
    site.links["Sport"].tap()
    there(site.links["Renfo"]).tap()
    there(site.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Historique'")).firstMatch).tap()
    let delete = there(site.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Supprimer la séance'")).firstMatch)
    delete.tap()
    // It has no title to be found by
    let question = there(app.alerts.firstMatch)
    XCTAssert(question.staticTexts["Supprimer cette séance du carnet ?"].exists)
    picture("question")
    question.buttons["Annuler"].tap()
    XCTAssert(delete.exists)
    delete.tap()
    there(question.buttons["OK"]).tap()
    XCTAssert(delete.waitForNonExistence(timeout: 15))
  }

  private func tickOnTheWidget() throws {
    XCUIDevice.shared.press(.home)
    there(board.icons["Health"])
    // Apple's own Health is on another page, out of reach
    let icon = try XCTUnwrap(board.icons.matching(identifier: "Health").allElementsBoundByIndex.first { $0.isHittable })
    // The phone learns of a new app's widgets a moment after the app is there: its menu has none before
    let medium = board.buttons["Medium-sized widget"]
    for _ in 1...5 {
      icon.press(forDuration: 1.6)
      if medium.waitForExistence(timeout: 5) { break }
      board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65)).tap()
    }
    there(medium).tap()
    let done = there(board.buttons["C’est fait, Rappeler le garage"])
    picture("widget")
    done.tap()
    XCTAssert(done.waitForNonExistence(timeout: 30))
    picture("widget-ticked")
  }

  @discardableResult private func there(_ element: XCUIElement, line: UInt = #line) -> XCUIElement {
    XCTAssert(element.waitForExistence(timeout: 30), "no \(element)", line: line)
    return element
  }

  private func picture(_ name: String) {
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
