import SwiftUI
import WidgetKit

struct Entry: TimelineEntry { let date: Date; let text: String }
struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(date: .now, text: "…") }
  func getSnapshot(in context: Context, completion: @escaping @Sendable (Entry) -> Void) { completion(Entry(date: .now, text: "photo")) }
  func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<Entry>) -> Void) {
    completion(Timeline(entries: [Entry(date: .now, text: Probe.read())], policy: .never))
  }
}
struct DayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "day", provider: Provider()) { DayView(text: $0.text) }
      .configurationDisplayName("Ma journée").description("La journée.").supportedFamilies([.systemSmall, .systemMedium])
  }
}
@main struct HealthWidgets: WidgetBundle { var body: some Widget { DayWidget() } }
