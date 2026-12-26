import AppIntents
import Foundation
import Security
import SwiftUI
import UserNotifications

enum Probe {
  static var group: String { Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String ?? "?" }
  static var query: [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrAccessGroup as String: group, kSecAttrService as String: "probe"]
  }
  static func write(_ text: String) -> OSStatus {
    SecItemDelete(query as CFDictionary)
    var item = query
    item[kSecValueData as String] = Data(text.utf8)
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(item as CFDictionary, nil)
  }
  static func read() -> String {
    var item = query
    item[kSecReturnData as String] = true
    var found: CFTypeRef?
    let status = SecItemCopyMatching(item as CFDictionary, &found)
    return (found as? Data).map { String(decoding: $0, as: UTF8.self) } ?? "status \(status)"
  }
  static var folder: String {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.lastPathComponent ?? "no folder"
  }
}

// What an extension may do: it plans a notification, and writes the Keychain, from the widget's process
struct TickIntent: AppIntent {
  static let title: LocalizedStringResource = "Cocher"
  func perform() async throws -> some IntentResult {
    let content = UNMutableNotificationContent()
    content.title = "from the widget"
    let center = UNUserNotificationCenter.current()
    var said = "planned by \(Bundle.main.bundleIdentifier ?? "?")"
    do {
      try await center.add(UNNotificationRequest(identifier: "widget", content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 3600, repeats: false)))
    } catch { said = "refused: \(error)" }
    _ = Probe.write(said)
    return .result()
  }
}
