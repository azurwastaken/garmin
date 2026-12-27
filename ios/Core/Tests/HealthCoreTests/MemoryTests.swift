import Foundation
import Testing

@testable import HealthCore

@Suite("What is to remember")
struct MemoryTests {
  private func thing(_ id: String, _ day: String?, _ clock: String? = nil) -> Thing {
    Thing(id: id, text: "chose \(id)", due: day.map { Due(day: $0, clock: clock) })
  }

  @Test("rings at its clock, or at 09:00, in Paris's time, the next ones first")
  func rings() throws {
    let now = try #require(Paris.instant("2026-12-26", "10:00"))
    let kept = reminders(
      for: [
        thing("late", "2026-12-25"), thing("today past", "2026-12-26"), thing("tonight", "2026-12-26", "19:00"),
        thing("undated", nil), thing("summer", "2027-07-01"), thing("tomorrow", "2026-12-27", "08:30"),
      ], after: now)
    #expect(kept.map(\.id) == ["tonight", "tomorrow", "summer"])
    #expect(kept.first?.text == "chose tonight")
    #expect(kept.map(\.at.hour) == [19, 8, 9])
    #expect(kept.allSatisfy { $0.at.timeZone?.identifier == "Europe/Paris" })
    #expect(try #require(kept.last?.at.date).timeIntervalSince1970 == 1_814_425_200)
    #expect(reminders(for: [thing("now", "2026-12-26", "10:00")], after: now).isEmpty)
  }

  @Test("keeps the next 60")
  func sixty() throws {
    let now = try #require(Paris.instant("2026-12-26", "10:00"))
    let many = (1...70).map { thing("\($0)", "2027-01-\(String(format: "%02d", $0 % 28 + 1))", "12:00") }
    #expect(reminders(for: many, after: now).count == 60)
  }

  @Test("says back what the site says")
  func words() throws {
    struct Said: Decodable { let kept: [Thing], today: String, words: String }
    let all = try JSONDecoder().decode([Said].self, from: answer("kept-words"))
    #expect(all.count == 5)
    for said in all { #expect(saidBack(said.kept, today: said.today) == said.words) }
  }
}
