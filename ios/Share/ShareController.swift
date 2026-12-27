import HealthCore
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// The share sheet: what was shared, in « Dis-moi »
final class ShareController: UINavigationController {
  override func viewDidLoad() {
    super.viewDidLoad()
    Task { show(await shared()) }
  }

  private func show(_ say: Say) {
    guard let session = (try? Vault.access())?.session else { return refuse() }
    let web = WebController(
      session.server, entering: .say(say), changed: { Task { await Round.run(at: .now) } }, changeAddress: { [unowned self] in refuse() })
    end("Terminé", over: web) { await Round.run(at: .now) }
  }

  /// Signing in, and the address, are the app's
  private func refuse() {
    let page = UIViewController()
    page.view.backgroundColor = .systemBackground
    var said = UIContentUnavailableConfiguration.empty()
    said.text = Refusal.signedOut.words
    page.contentUnavailableConfiguration = said
    end("Fermer", over: page) {}
  }

  private func end(_ title: String, over page: UIViewController, _ last: @escaping () async -> Void) {
    page.navigationItem.rightBarButtonItem = UIBarButtonItem(
      title: title,
      primaryAction: UIAction { [unowned self] _ in
        Task {
          await last()
          extensionContext?.completeRequest(returningItems: nil)
        }
      })
    setViewControllers([page], animated: false)
  }

  private func shared() async -> Say {
    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let given = items.flatMap { $0.attachments ?? [] }
    var words: [String] = []
    var photo: Data?
    for one in given {
      if one.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
        photo = await data(one).flatMap(reduced)
      } else if let link = await read(URL.self, one) {
        words.append(link.absoluteString)
      } else if let text = await read(String.self, one) {
        words.append(text)
      }
    }
    return Say(words: words.isEmpty ? nil : words.joined(separator: "\n"), photo: photo)
  }

  private func data(_ item: NSItemProvider) async -> Data? {
    await withCheckedContinuation { found in
      _ = item.loadDataRepresentation(for: .image) { data, _ in found.resume(returning: data) }
    }
  }

  private func read<Value: _ObjectiveCBridgeable & Sendable>(_: Value.Type, _ item: NSItemProvider) async -> Value?
  where Value._ObjectiveCType: NSItemProviderReading {
    guard item.canLoadObject(ofClass: Value.self) else { return nil }
    return await withCheckedContinuation { found in
      _ = item.loadObject(ofClass: Value.self) { value, _ in found.resume(returning: value) }
    }
  }

  /// 2048 pixels at most, without ever holding the whole picture: an extension has little memory
  private func reduced(_ data: Data) -> Data? {
    let options = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2048,
    ] as [CFString: Any]
    return CGImageSourceCreateWithData(data as CFData, nil)
      .flatMap { CGImageSourceCreateThumbnailAtIndex($0, 0, options as CFDictionary) }
      .flatMap { UIImage(cgImage: $0).jpegData(compressionQuality: 0.85) }
  }
}
