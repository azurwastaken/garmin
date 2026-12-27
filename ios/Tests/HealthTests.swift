import HealthCore
import Testing
@testable import Health

@Suite struct HealthTests {
  @Test func starts() { #expect(Session.name == "health_web") }
}
