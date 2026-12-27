import AppIntents
import HealthCore
import SwiftUI
import WidgetKit

/// The site's typefaces and inks (public/themes/refuge.css)
extension Font {
  static func words(_ size: CGFloat) -> Font { .custom("Newsreader-Regular", size: size) }
  static func label(_ size: CGFloat) -> Font { .custom("Archivo-Regular", size: size) }
  static func strong(_ size: CGFloat) -> Font { .custom("Archivo-SemiBold", size: size) }
}

extension Color {
  static let gold = Color(red: 1, green: 0.929, blue: 0.773)
  static let sheet = Color(red: 0.957, green: 0.894, blue: 0.769)
  static let ink = Color(red: 0.082, green: 0.184, blue: 0.149)
  static let quiet = Color(red: 0.298, green: 0.388, blue: 0.337)
  static let fir = Color(red: 0.157, green: 0.353, blue: 0.247)
}

extension Sky {
  /// The page's colour under this light
  var page: Color {
    switch self {
    case .dawn: Color(red: 0.047, green: 0.145, blue: 0.118)
    case .noon: Color(red: 0.035, green: 0.153, blue: 0.137)
    case .night: Color(red: 0.035, green: 0.086, blue: 0.161)
    }
  }
}

extension Glance {
  /// Words that climb into the sky: written smaller, over a darker landscape
  var long: Bool { words.count > 60 }
}

/// The site's landscape at that light, the page's colour coming up from below, or over all of it
struct Landscape: View {
  let sky: Sky
  let dimmed: Bool

  @Environment(\.displayScale) private var density

  init(_ sky: Sky, dimmed: Bool = false) {
    self.sky = sky
    self.dimmed = dimmed
  }

  var body: some View {
    GeometryReader { place in
      let picture = UIImage(named: "\(sky.rawValue)-square.webp") ?? UIImage()
      let scale = max(place.size.width / picture.size.width, place.size.height / picture.size.height)
      let height = picture.size.height * scale
      Image(uiImage: picture.reduced(by: scale * density))
        .resizable()
        .frame(width: picture.size.width * scale, height: height)
        // Three quarters down what does not fit: the lake
        .position(x: place.size.width / 2, y: height / 2 + (place.size.height - height) * 0.74)
    }
    .clipped()
    .overlay {
      LinearGradient(
        stops: [
          .init(color: sky.page.opacity(dimmed ? 0.66 : 0), location: 0.4),
          .init(color: sky.page.opacity(dimmed ? 0.74 : 0.4), location: 0.62),
          .init(color: sky.page.opacity(0.88), location: 0.9),
        ], startPoint: .top, endPoint: .bottom)
    }
    .accessibilityHidden(true)
  }
}

extension UIImage {
  /// No more of it than is drawn: WidgetKit refuses the widget whose picture is much larger than itself
  func reduced(by scale: CGFloat) -> UIImage {
    guard scale < 1 else { return self }
    return preparingThumbnail(of: CGSize(width: size.width * scale, height: size.height * scale)) ?? self
  }
}

/// What the widget draws: the day's words under Paris's weather, and beside them what is to remember,
/// ticked in place
struct DayView: View {
  private let moment: Moment
  private let family: WidgetFamily

  @Environment(\.widgetRenderingMode) private var mode

  init(_ moment: Moment, _ family: WidgetFamily) {
    self.moment = moment
    self.family = family
  }

  private var things: [Thing] { moment.glance.things }

  var body: some View {
    switch family {
    // Hidden from a locked phone when its owner says so
    case .accessoryInline: Text(moment.glance.short).privacySensitive()
    case .accessoryRectangular: lock.privacySensitive()
    case .systemMedium where !things.isEmpty:
      HStack(alignment: .bottom, spacing: 12) {
        words(18)
        sheet
      }
    case .systemMedium: words(21)
    default: words(18)
    }
  }

  private var lock: some View {
    VStack(alignment: .leading) {
      Text(moment.glance.short).font(.headline).lineLimit(things.isEmpty ? 3 : 2).widgetAccentable()
      if let thing = things.first { Text(thing.text).lineLimit(1) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  /// The weather only where the day's words keep their size under it: long ones have the whole place
  private func words(_ size: CGFloat) -> some View {
    ViewThatFits(in: .vertical) {
      if let weather = moment.weather {
        VStack(alignment: .leading, spacing: 4) {
          box(weather)
          day(size)
        }
      }
      day(size).minimumScaleFactor(0.7)
    }
  }

  private func day(_ size: CGFloat) -> some View {
    Text(moment.glance.words)
      .font(.words(moment.glance.long ? min(size, 16) : size))
      .foregroundStyle(Color.gold)
      .padding(4)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
  }

  private func box(_ weather: Weather) -> some View {
    HStack(spacing: 5) {
      Image(systemName: weather.symbol).font(.system(size: 13)).foregroundStyle(fir)
      Text("\(weather.degrees)°".replacing("-", with: "−")).font(.strong(13)).foregroundStyle(ink)
      Text("Paris").font(.label(11.5)).foregroundStyle(faint)
    }
    .padding(.horizontal, 10)
    .frame(height: 26)
    .background(paper, in: .capsule)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Paris, \(weather.degrees) degrés, \(weather.words)")
  }

  private var sheet: some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(things.prefix(2)) { row($0) }
      if things.count > 2 {
        Text(things.count == 3 ? "et une autre" : "et \(things.count - 2) autres").font(.label(11.5)).foregroundStyle(faint)
      }
    }
    .padding(.horizontal, 12)
    .frame(width: 164)
    .frame(maxHeight: .infinity)
    .background(paper, in: .rect(cornerRadius: 16))
    // Larger, two things no longer hold in it
    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
  }

  private func row(_ thing: Thing) -> some View {
    HStack(spacing: 8) {
      Button(intent: DoneIntent(thing.id)) {
        Circle().strokeBorder(fir, lineWidth: 1.6).frame(width: 20, height: 20).contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("C’est fait, \(thing.text)")
      Link(destination: Place.memory.link) {
        VStack(alignment: .leading, spacing: 1) {
          Text(thing.text).font(.strong(13)).lineLimit(2).foregroundStyle(ink)
          if let when = when(thing) { Text(when).font(.label(11.5)).foregroundStyle(faint) }
        }
      }
      Spacer(minLength: 0)
    }
  }

  /// Tinted by the system, a widget keeps its shapes alone: a full sheet would hide its words
  private var paper: Color { mode == .fullColor ? .sheet : .white.opacity(0.12) }
  private var ink: Color { mode == .fullColor ? .ink : .primary }
  private var fir: Color { mode == .fullColor ? .fir : .primary }
  private var faint: Color { mode == .fullColor ? .quiet : .secondary }

  private func when(_ thing: Thing) -> String? {
    guard let due = thing.due else { return nil }
    return due.day < Paris.day(of: moment.date) ? "en retard" : due.clock
  }
}
