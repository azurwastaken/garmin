import HealthCore
import SwiftUI

/// The first screen: the address of one's own Health, drawn as the site draws its login
struct AddressView: View {
  private let chosen: (Server) -> Void

  @State private var typed: String
  @State private var problem: String?
  @State private var asking = false

  /// `kept`: the address so far, already written
  init(_ kept: Server?, _ chosen: @escaping (Server) -> Void) {
    self.chosen = chosen
    _typed = State(initialValue: kept?.origin.absoluteString ?? "")
  }

  var body: some View {
    let sky = Sky(at: .now)
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Landscape(sky).containerRelativeFrame(.vertical) { height, _ in height * 0.4 }
        VStack(alignment: .leading, spacing: 16) {
          Text("Bonjour.").font(.custom("Newsreader-Medium", size: 44, relativeTo: .largeTitle)).foregroundStyle(Color.gold)
            .accessibilityAddTraits(.isHeader)
          Text("L’adresse de ton Health, celle que tu ouvres dans ton navigateur.").font(.label(17))
          TextField("Adresse", text: $typed, prompt: Text("sante.exemple.fr").foregroundStyle(.white.opacity(0.5)))
            .accessibilityLabel("Adresse")
            .font(.label(17)).tint(.gold)
            .keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            .submitLabel(.go).onSubmit(ask)
            .padding(.horizontal, 16).frame(minHeight: 48)
            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Color.gold.opacity(0.6)) }
          if let problem { Text(problem).font(.label(15)).foregroundStyle(Color.gold) }
          Button(action: ask) {
            Text(asking ? "Un instant…" : "Continuer").font(.strong(17)).frame(maxWidth: .infinity, minHeight: 48)
          }
          .foregroundStyle(Color.ink).background(Color.gold, in: .capsule).disabled(asking)
        }
        .padding(24)
      }
    }
    .scrollBounceBehavior(.basedOnSize)
    .ignoresSafeArea(edges: .top)
    .foregroundStyle(.white)
    .background(sky.page)
    .preferredColorScheme(.dark)
  }

  private func ask() {
    guard let server = Server(typed: typed) else {
      problem = "Ce n’est pas une adresse en https."
      return
    }
    problem = nil
    asking = true
    Task {
      if await Health.answers(server) { chosen(server) } else { problem = "Health ne répond pas à cette adresse." }
      asking = false
    }
  }
}
