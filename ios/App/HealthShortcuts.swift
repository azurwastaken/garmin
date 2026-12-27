import AppIntents

/// What one can say to Siri, or give the Action button
struct HealthShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: SayIntent(), phrases: ["Dis-moi dans \(.applicationName)", "Ouvre Dis-moi dans \(.applicationName)"],
      shortTitle: "Dis-moi", systemImageName: "text.bubble")
    AppShortcut(
      intent: RememberIntent(), phrases: ["Retiens dans \(.applicationName)", "Retiens quelque chose dans \(.applicationName)"],
      shortTitle: "Retiens", systemImageName: "bookmark")
    AppShortcut(
      intent: CoffeeIntent(), phrases: ["Un café dans \(.applicationName)", "Note un café dans \(.applicationName)"],
      shortTitle: "Un café", systemImageName: "cup.and.saucer")
    AppShortcut(
      intent: DayIntent(), phrases: ["Ma journée dans \(.applicationName)", "Dis ma journée dans \(.applicationName)"],
      shortTitle: "Ma journée", systemImageName: "sun.horizon")
  }
}
