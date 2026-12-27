import Foundation

/// The weather of an hour
public struct Weather: Equatable, Sendable {
  public let degrees: Int
  /// The system's picture of it
  public let symbol: String
  /// The same in a word, for whoever listens to the screen
  public let words: String

  /// The codes are the World Meteorological Organization's, as Open-Meteo lists them
  init(degrees: Double, code: Int, day: Bool) {
    self.degrees = Int(degrees.rounded())
    (symbol, words) =
      switch code {
      case 0: day ? ("sun.max.fill", "soleil") : ("moon.stars.fill", "ciel clair")
      case 1, 2: (day ? "cloud.sun.fill" : "cloud.moon.fill", "éclaircies")
      case 45, 48: ("cloud.fog.fill", "brouillard")
      case 51...57: ("cloud.drizzle.fill", "bruine")
      case 61...67, 80...82: ("cloud.rain.fill", "pluie")
      case 71...77, 85, 86: ("cloud.snow.fill", "neige")
      case 95...99: ("cloud.bolt.rain.fill", "orage")
      default: ("cloud.fill", "nuages")
      }
  }
}

/// Paris's weather for the hours to come, as Open-Meteo gives it (open-meteo.com, CC BY 4.0). It is
/// asked about Paris, whoever asks: the light of the hour is Paris's too.
struct Forecast: Codable, Equatable, Sendable {
  static let paris = URL(
    string: "https://api.open-meteo.com/v1/forecast?latitude=48.86&longitude=2.35"
      + "&hourly=temperature_2m,weather_code&forecast_hours=24&timeformat=unixtime")!

  /// One list for each thing asked, an hour a row
  struct Hours: Codable, Equatable, Sendable {
    let time: [TimeInterval]
    let degrees: [Double]
    let code: [Int]

    private enum CodingKeys: String, CodingKey {
      case time
      case degrees = "temperature_2m"
      case code = "weather_code"
    }
  }
  let hourly: Hours

  /// The hour's one is in, none before the first nor after the last. Its night is the landscape's
  func weather(at date: Date) -> Weather? {
    zip(hourly.time, zip(hourly.degrees, hourly.code))
      .first { hour, _ in (0..<3600).contains(date.timeIntervalSince1970 - hour) }
      .map { _, hour in Weather(degrees: hour.0, code: hour.1, day: Sky(at: date) != .night) }
  }
}
