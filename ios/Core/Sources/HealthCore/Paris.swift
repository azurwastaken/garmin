import Foundation

/// Europe/Paris, wherever the phone is
public enum Paris {
  static let calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.locale = french
    calendar.timeZone = TimeZone(identifier: "Europe/Paris")!
    return calendar
  }()
  static let french = Locale(identifier: "fr_FR")

  /// « 2026-12-26 »
  public static func day(of date: Date) -> String {
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
  }

  /// Its wall clock, in minutes after midnight
  static func minute(of date: Date) -> Int {
    let parts = calendar.dateComponents([.hour, .minute], from: date)
    return parts.hour! * 60 + parts.minute!
  }

  /// The day one is in: it begins at 05:00 (src/day/day.ts, partOf), or two hours before the wake when
  /// that is earlier (src/day/view.ts, upEarly). Until then it is still the evening before's.
  static func waking(_ date: Date, wake: String?) -> String {
    let begins = min(dawn, wake.flatMap(minutes).map { $0 - 120 } ?? dawn)
    return minute(of: date) < begins ? day(of: calendar.date(byAdding: .day, value: -1, to: date)!) : day(of: date)
  }
  private static let dawn = 5 * 60

  static func instant(_ day: String, _ clock: String) -> Date? {
    parts(day, clock).flatMap(calendar.date)
  }

  /// The same, a clock before 05:00 being the night's, on the next day
  static func night(_ day: String, _ clock: String) -> Date? {
    guard let at = instant(day, clock), let minutes = minutes(clock) else { return nil }
    return minutes < dawn ? calendar.date(byAdding: .day, value: 1, to: at) : at
  }

  /// A day and a clock, with their time zone
  static func parts(_ day: String, _ clock: String) -> DateComponents? {
    let date = day.split(separator: "-").compactMap { Int($0) }
    guard date.count == 3, let minutes = minutes(clock) else { return nil }
    return DateComponents(
      calendar: calendar, timeZone: calendar.timeZone, year: date[0], month: date[1], day: date[2],
      hour: minutes / 60, minute: minutes % 60)
  }

  private static func minutes(_ clock: String) -> Int? {
    let parts = clock.split(separator: ":").compactMap { Int($0) }
    return parts.count == 2 ? parts[0] * 60 + parts[1] : nil
  }

  /// « mardi 29 décembre », « vendredi 1er janvier 2027 »: its year when it is not today's
  static func said(_ day: String, today: String) -> String {
    guard let date = instant(day, "12:00") else { return day }
    let parts = calendar.dateComponents([.weekday, .day, .month], from: date)
    let first = parts.day == 1 ? "1er" : "\(parts.day!)"
    let year = day.prefix(4) == today.prefix(4) ? "" : " \(day.prefix(4))"
    return "\(calendar.weekdaySymbols[parts.weekday! - 1]) \(first) \(calendar.monthSymbols[parts.month! - 1])\(year)"
  }
}
