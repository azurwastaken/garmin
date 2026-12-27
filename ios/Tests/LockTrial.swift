import SwiftUI
import Testing
import WidgetKit

@testable import Health
@testable import HealthCore

/// Tried on the live Mac alone: the lock screen's two sizes, and the home's in the largest text
@MainActor struct LockTrial {
  @Test func draws() throws {
    let now = Date.now
    let day = Paris.day(of: now)
    let things = [Thing(id: "1", text: "Rappeler le garage", due: Due(day: day, clock: "19:00")), Thing(id: "2", text: "Acheter des ampoules pour la cuisine", due: nil)]
    for (name, words) in [("short", "Fais les séances prévues."), ("long", "Footing : fais la séance prévue en facile, arrête si la douleur dépasse 3 sur 10.")] {
      let morning = Morning(day: day, decision: Decision(text: words), sleep: Sleep(tonight: nil, sentence: ""), today: Planned(sessions: []), status: nil, pains: [])
      let weather = Forecast(hourly: .init(time: [now.timeIntervalSince1970], degrees: [-3], code: [71]))
      for (kind, list) in [("with", things), ("without", [])] {
        let moment = Moment(.read(Visit(at: now, morning: morning, things: list, races: [], weather: weather)), at: now)
        let lock = VStack(alignment: .leading, spacing: 20) {
          DayView(moment, .accessoryInline)
          DayView(moment, .accessoryRectangular).frame(width: 160, height: 72).border(.white.opacity(0.3))
        }
        .padding(20).foregroundStyle(.white).background(Color(white: 0.25))
        keep(lock, "lock-\(name)-\(kind)")
        for size in [DynamicTypeSize.large, .xxxLarge, .accessibility3] {
          let home = DayView(moment, .systemMedium).padding(16).frame(width: 338, height: 158)
            .background { Landscape(moment.sky, dimmed: moment.glance.long) }.clipShape(.rect(cornerRadius: 24)).dynamicTypeSize(size)
          keep(home, "home-\(name)-\(kind)-\(size)")
        }
      }
    }
  }

  private func keep(_ view: some View, _ name: String) {
    let renderer = ImageRenderer(content: view)
    renderer.scale = 3
    if let picture = renderer.uiImage { Attachment.record(picture, named: name) }
  }
}
