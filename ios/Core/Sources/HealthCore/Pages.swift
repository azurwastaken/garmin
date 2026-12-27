import Foundation

/// The site's pages the app opens by itself
public enum Place: String, Sendable {
  case home = "/"
  case memory = "/memoire"

  /// A widget's tap. Its scheme is registered nowhere: a widget opens its own app
  public var link: URL { URL(string: "health://\(rawValue)")! }

  public init?(link: URL) {
    guard link.scheme == "health" else { return nil }
    self.init(rawValue: link.path())
  }
}

/// What « Dis-moi » is opened with: words, a photo, both, or neither, the box just open
public struct Say: Equatable, Sendable {
  public let words: String?
  public let photo: Data?

  public init(words: String? = nil, photo: Data? = nil) {
    self.words = words
    self.photo = photo
  }
}

public enum Entrance: Equatable, Sendable {
  case page(Place)
  case say(Say)
}

/// The site's life in the web view, alone: what happens to it gives the one thing to do next
public struct Pages: Equatable, Sendable {
  /// The « Dis-moi » of the page on screen: refused by it for now, or given and not answered yet
  public enum Word: Equatable, Sendable {
    case none, waiting(Say), given(Say)
  }

  /// `empty`: nothing was asked of the site yet. `loading` and `unreachable` hold what the next page
  /// is to be given.
  public enum State: Equatable, Sendable {
    case empty, loading(Say?), shown(Word), unreachable(Say?)

    /// What is still to be given
    fileprivate var say: Say? {
      switch self {
      case .empty, .shown(.none): nil
      case .loading(let say), .unreachable(let say): say
      case .shown(.waiting(let say)), .shown(.given(let say)): say
      }
    }
  }

  /// `returned`: back to the front. `taken` and `refused`: what the page answered to a « Dis-moi »
  public enum Event {
    case entered(Entrance), loaded, failed, lost, retried, returned, taken(Say), refused(Say)
  }

  public enum Order: Equatable, Sendable {
    case load(Place), reload, say(Say), nothing
  }

  public private(set) var state = State.empty
  /// The last place asked for
  private var place = Place.home

  public init() {}

  public mutating func took(_ event: Event) -> Order {
    switch (event, state) {
    case (.entered(.page(let next)), _):
      place = next
      return load()
    case (.entered(.say(let say)), .shown), (.returned, .shown(.waiting(let say))):
      return give(say)
    case (.entered(.say(let say)), .loading):
      state = .loading(say)
      return .nothing
    case (.entered(.say(let say)), .empty), (.entered(.say(let say)), .unreachable):
      state = .loading(say)
      return .load(place)
    case (.loaded, .loading), (.loaded, .shown), (.loaded, .unreachable):
      if let say = state.say { return give(say) }
      state = .shown(.none)
      return .nothing
    case (.failed, .loading), (.failed, .shown):
      state = .unreachable(state.say)
      return .nothing
    case (.lost, .loading), (.retried, .unreachable), (.returned, .unreachable):
      return load()
    case (.lost, .shown):
      state = .loading(state.say)
      return .reload
    case (.taken(let say), .shown) where state.say == say:
      state = .shown(.none)
      return .nothing
    case (.refused(let say), .shown) where state.say == say:
      state = .shown(.waiting(say))
      return .nothing
    default:
      return .nothing
    }
  }

  private mutating func load() -> Order {
    state = .loading(state.say)
    return .load(place)
  }

  private mutating func give(_ say: Say) -> Order {
    state = .shown(.given(say))
    return .say(say)
  }
}
