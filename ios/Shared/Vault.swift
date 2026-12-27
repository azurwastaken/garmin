import Foundation
import HealthCore
import Security

/// The app group, which holds what the app and its extensions share (ios/project.yml)
private let group = Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String ?? ""

/// Who is signed in, in the Keychain: the app and its extensions read the same one
enum Vault {
  /// None before a first server. `unreachable` when the Keychain cannot be read, a phone restarted and
  /// not unlocked since: no sign-out
  static func access() throws(Refusal) -> Access? {
    var asked = item
    asked[kSecReturnData] = true
    var found: CFTypeRef?
    switch SecItemCopyMatching(asked as CFDictionary, &found) {
    case errSecSuccess: return (found as? Data).flatMap { try? JSONDecoder().decode(Access.self, from: $0) }
    case errSecItemNotFound: return nil
    default: throw .unreachable
    }
  }

  static func keep(_ access: Access?) {
    guard let access, let data = try? JSONEncoder().encode(access) else {
      SecItemDelete(item as CFDictionary)
      return
    }
    if SecItemUpdate(item as CFDictionary, [kSecValueData: data] as CFDictionary) == errSecItemNotFound {
      let new = [kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as [CFString: Any]
      SecItemAdd(item.merging(new) { $1 } as CFDictionary, nil)
    }
  }

  /// A session the server refused, unless a newer one was kept since
  static func signOut(_ refused: Session) {
    if (try? access())?.session == refused { keep(.signedOut(refused.server)) }
  }

  private static var item: [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrAccessGroup: group, kSecAttrService: "access"]
  }
}

/// The last reading: what a widget shows without a network
enum Shelf {
  static func visit() -> Visit? {
    file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Visit.self, from: $0) }
  }

  static func put(_ visit: Visit?) {
    guard let file else { return }
    if let visit, let data = try? JSONEncoder().encode(visit) {
      try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } else {
      try? FileManager.default.removeItem(at: file)
    }
  }

  private static var file: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appending(path: "visit.json")
  }
}

/// Some work on the server with the session kept here. One the server refuses is forgotten.
func asking<T: Sendable>(_ work: @Sendable (Health) async throws(Refusal) -> T) async throws(Refusal) -> T {
  guard let session = try Vault.access()?.session else { throw .signedOut }
  do {
    return try await work(Health(session))
  } catch {
    if error == .signedOut { Vault.signOut(session) }
    throw error
  }
}
