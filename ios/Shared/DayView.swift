import SwiftUI
import WidgetKit

struct DayView: View {
  let text: String
  var body: some View {
    VStack(alignment: .leading) {
      Text(text).font(.custom("Newsreader-Regular", size: 18))
      Button(intent: TickIntent()) { Text("Cocher") }
      Link(destination: URL(string: "health:///memoire")!) { Text("Ranger") }
    }
    .containerBackground(for: .widget) {
      Image(uiImage: UIImage(named: "night-square.webp") ?? UIImage()).resizable().aspectRatio(contentMode: .fill)
    }
  }
}
