import HealthCore
import SwiftUI
import WidgetKit

@main
struct HealthWidgets: WidgetBundle {
  var body: some Widget {
    DayWidget()
    SayControl()
    CoffeeControl()
  }
}

struct DayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "day", provider: DayProvider()) { Entry(moment: $0) }
      .configurationDisplayName("Ma journée")
      .description("Ta journée en une phrase, ce qu’il y a à retenir, et la météo de Paris (Open-Meteo).")
      .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
  }

  private struct Entry: View {
    let moment: Moment
    @Environment(\.widgetFamily) private var family

    var body: some View {
      DayView(moment, family).containerBackground(for: .widget) {
        // The lock screen shows none
        if [.systemSmall, .systemMedium].contains(family) { Landscape(moment.sky, dimmed: moment.glance.long) }
      }
    }
  }
}

extension Moment: @retroactive TimelineEntry {}

struct DayProvider: TimelineProvider {
  func placeholder(in _: Context) -> Moment { Moment(.unread, at: .now) }

  /// The gallery's picture, at once: the last reading, whenever it was
  func getSnapshot(in _: Context, completion: @escaping @Sendable (Moment) -> Void) {
    Task { completion(Moment(await Round.read(at: .now, within: .infinity), at: .now)) }
  }

  /// Six hours ahead, read again after thirty minutes. Never a whole round: the widget would have
  /// itself drawn again for ever
  func getTimeline(in _: Context, completion: @escaping @Sendable (Timeline<Moment>) -> Void) {
    Task {
      let now = Date.now
      let reading = await Round.read(at: now, within: 60)
      await Round.plan(reading, at: now)
      let ahead = moments(of: reading, from: now, until: now.addingTimeInterval(6 * 3600))
      completion(Timeline(entries: ahead, policy: .after(now.addingTimeInterval(30 * 60))))
    }
  }
}

struct SayControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "say") {
      ControlWidgetButton(action: SayIntent()) { Label("Dis-moi", systemImage: "text.bubble") }
    }
    .displayName("Dis-moi")
    .description("Ouvre « Dis-moi ».")
  }
}

struct CoffeeControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "coffee") {
      ControlWidgetButton(action: CoffeeIntent()) { Label("Un café", systemImage: "cup.and.saucer") }
    }
    .displayName("Un café")
    .description("Note un double long, maintenant.")
  }
}
