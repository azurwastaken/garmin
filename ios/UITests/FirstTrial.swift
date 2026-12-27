import XCTest

/// Tried on the live Mac alone: how long the site's first page takes on a phone just erased
@MainActor final class FirstTrial: XCTestCase {
  func testFirst() throws {
    let app = XCUIApplication()
    app.launch()
    let address = app.textFields["Adresse"]
    guard address.waitForExistence(timeout: 90) else { return XCTFail("no address") }
    address.tap()
    address.typeText("\(try XCTUnwrap(ProcessInfo.processInfo.environment["SERVER"]))\n")
    let start = Date()
    let since = { String(format: "%.1f s", Date().timeIntervalSince(start)) }
    let password = app.webViews.firstMatch.secureTextFields.firstMatch
    let again = app.buttons["Réessayer"]
    var said = false
    while Date().timeIntervalSince(start) < 200 {
      if password.exists { return print("PROBE first page after \(since())") }
      if !said, again.exists { said = true; print("PROBE « Health ne répond pas » after \(since())") }
      sleep(1)
    }
    XCTFail("no first page after \(since())")
  }
}
