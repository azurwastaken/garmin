import AppIntents
import HealthCore

/// The one way into the app from outside it: a widget's link, an intent, a notification
@MainActor final class Door {
  static let shared = Door()

  private var came: Entrance?

  /// The scene's. What came before it goes in then
  var opens: ((Entrance) -> Void)? {
    didSet {
      guard let opens, let first = came else { return }
      came = nil
      opens(first)
    }
  }

  func enter(_ entrance: Entrance) {
    if let opens { opens(entrance) } else { came = entrance }
  }
}

/// The widget's button. Refused, the thing is still there to tick: the widget was drawn again by then
struct DoneIntent: AppIntent {
  static let title: LocalizedStringResource = "C’est fait"
  static let isDiscoverable = false

  @Parameter(title: "La chose") var thing: String

  init() {}
  init(_ thing: Thing.ID) { self.thing = thing }

  func perform() async throws -> some IntentResult {
    try await Round.done(thing, at: .now)
    return .result()
  }
}

struct RememberIntent: AppIntent {
  static let title: LocalizedStringResource = "Retiens"
  static let description = IntentDescription("Garde une chose à retenir, datée quand tu dis pour quand.")

  @Parameter(title: "Quoi", requestValueDialog: "Que faut-il retenir ?") var text: String

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(
      dialog: await said { [text] () async throws(Refusal) in
        let kept = try await asking { health async throws(Refusal) in try await health.remember(text) }
        await Round.run(at: .now)
        return saidBack(kept, today: Paris.day(of: .now))
      })
  }
}

struct CoffeeIntent: AppIntent {
  static let title: LocalizedStringResource = "Un café"
  static let description = IntentDescription("Note un double long, maintenant.")

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(
      dialog: await said { () async throws(Refusal) in
        let coffee = try await asking { health async throws(Refusal) in try await health.coffee() }
        return "Double long noté, \(coffee.mg) mg."
      })
  }
}

struct DayIntent: AppIntent {
  static let title: LocalizedStringResource = "Ma journée"
  static let description = IntentDescription("Dit ta journée, et ce qu’il y a à retenir.")

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let reading = await Round.read(at: .now, within: 60)
    return .result(dialog: "\(Glance(reading, at: .now).spoken)")
  }
}

struct SayIntent: AppIntent {
  static let title: LocalizedStringResource = "Dis-moi"
  static let description = IntentDescription("Ouvre « Dis-moi ».")
  static let openAppWhenRun = true

  @MainActor func perform() async throws -> some IntentResult {
    Door.shared.enter(.say(Say()))
    return .result()
  }
}

/// What Siri says back, a refusal in its own words
private func said(_ work: () async throws(Refusal) -> String) async -> IntentDialog {
  do throws(Refusal) { return "\(try await work())" } catch { return "\(error.words)" }
}
