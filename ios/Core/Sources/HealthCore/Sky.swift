import Foundation

/// The light of the hour over Paris, the site's own rule (src/ui/light.ts): golden from 45 minutes
/// before to 45 after the sun rises, and the same around its setting. Named after the site's pictures.
public enum Sky: String, Codable, Sendable {
  case dawn, noon, night

  public init(at date: Date) {
    let golden = 45
    let now = Paris.minute(of: date)
    let (rise, set) = Sky.sun(of: date)
    if now < rise - golden || now >= set + golden {
      self = .night
    } else {
      self = now < rise + golden || now >= set - golden ? .dawn : .noon
    }
  }

  /// When the sun rises and sets that day, in minutes after midnight, to a few minutes (NOAA's short
  /// form, as sunOf in src/ui/day/dial.ts)
  private static func sun(of date: Date) -> (rise: Int, set: Int) {
    let day = Paris.calendar.dateComponents([.year, .month, .day], from: date)
    let (year, month) = (day.year!, day.month!)
    let before = 275 * month / 9 - (month + 9) / 12 * (year.isMultiple(of: 4) ? 1 : 2)
    let gamma = 2 * Double.pi / 365 * Double(before + day.day! - 30 - 1)
    let latitude = 48.86 * Double.pi / 180
    let longitude = 2.35
    let equation =
      229.18
      * (0.000_075 + 0.001_868 * cos(gamma) - 0.032_077 * sin(gamma) - 0.014_615 * cos(2 * gamma)
        - 0.040_849 * sin(2 * gamma))
    let declination =
      0.006_918 - 0.399_912 * cos(gamma) + 0.070_257 * sin(gamma) - 0.006_758 * cos(2 * gamma)
      + 0.000_907 * sin(2 * gamma)
    let half =
      acos(cos(90.833 * Double.pi / 180) / (cos(latitude) * cos(declination)) - tan(latitude) * tan(declination))
      * 180 / Double.pi
    let midday = Paris.calendar.date(bySettingHour: 12, minute: 0, second: 0, of: date)!
    let ahead = Double(Paris.calendar.timeZone.secondsFromGMT(for: midday)) / 60
    let noon = 720 - 4 * longitude - equation + ahead
    return (Int((noon - 4 * half).rounded()), Int((noon + 4 * half).rounded()))
  }
}
