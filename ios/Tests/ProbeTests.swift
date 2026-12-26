import Testing
import UIKit

@Suite struct HostedTests {
  @Test @MainActor func keychainAndPictures() {
    #expect(Probe.write("test") == 0)
    #expect(Probe.read() == "test")
    #expect(UIImage(named: "dawn-square.webp") != nil)
    #expect(UIFont(name: "Newsreader-Regular", size: 12) != nil)
    print("PROBE group \(Probe.group) folder \(Probe.folder)")
  }
}
