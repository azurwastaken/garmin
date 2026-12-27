import Foundation
import Testing

@testable import HealthCore

@Suite("The site's life in the web view")
struct PagesTests {
  let garage = Say(words: "rappeler le garage")
  let dentist = Say(words: "dentiste jeudi")

  /// The state and the orders left by events, from the start
  private func after(_ events: Pages.Event...) -> (state: Pages.State, orders: [Pages.Order]) {
    var pages = Pages()
    let orders = events.map { pages.took($0) }
    return (pages.state, orders)
  }

  @Test("opens home, then a widget's place, and asks again for the last one")
  func places() {
    let failed = after(.entered(.page(.home)), .entered(.page(.memory)), .failed)
    #expect(failed.orders == [.load(.home), .load(.memory), .nothing])
    #expect(failed.state == .unreachable(nil))
    let retried = after(.entered(.page(.memory)), .failed, .retried, .loaded)
    #expect(retried.orders == [.load(.memory), .nothing, .load(.memory), .nothing])
    #expect(retried.state == .shown(.none))
    #expect(after(.entered(.page(.memory)), .failed, .returned).orders.last == .load(.memory))
  }

  @Test("a cold « Dis-moi » opens home, then is given once, although the app comes back to the front")
  func cold() {
    let given = after(.entered(.say(garage)), .returned, .loaded, .returned)
    #expect(given.orders == [.load(.home), .nothing, .say(garage), .nothing])
    #expect(given.state == .shown(.given(garage)))
    #expect(after(.entered(.say(garage)), .loaded, .taken(garage)).state == .shown(.none))
  }

  @Test("one refused waits for the page to come back or for the next one")
  func refused() {
    let waiting = after(.entered(.page(.home)), .loaded, .entered(.say(garage)), .refused(garage))
    #expect(waiting.orders == [.load(.home), .nothing, .say(garage), .nothing])
    #expect(waiting.state == .shown(.waiting(garage)))
    // The login page refuses it, the site signed in takes it
    let signedIn = after(.entered(.say(garage)), .loaded, .refused(garage), .loaded)
    #expect(signedIn.orders.last == .say(garage))
    #expect(after(.entered(.say(garage)), .loaded, .refused(garage), .returned).orders.last == .say(garage))
  }

  @Test("one is kept through a widget's tap, a lost process and a server that does not answer")
  func kept() {
    let start: [Pages.Event] = [.entered(.say(garage)), .loaded, .refused(garage)]
    for (events, orders) in [
      ([.entered(.page(.memory)), .loaded], [.load(.memory), .say(garage)]),
      ([.lost, .loaded], [.reload, .say(garage)]),
      ([.lost, .lost, .loaded], [.reload, .load(.home), .say(garage)]),
      ([.failed, .retried, .loaded], [.nothing, .load(.home), .say(garage)]),
      ([.failed, .loaded], [.nothing, .say(garage)]),
    ] as [([Pages.Event], [Pages.Order])] {
      var pages = Pages()
      let given = (start + events).map { pages.took($0) }
      #expect(Array(given.dropFirst(start.count)) == orders)
      #expect(pages.state == .shown(.given(garage)))
    }
  }

  @Test("a later one takes the place of one not taken yet, whose late answer says nothing")
  func later() {
    #expect(after(.entered(.say(garage)), .entered(.say(dentist)), .loaded).orders == [.load(.home), .nothing, .say(dentist)])
    let late = after(.entered(.say(garage)), .loaded, .entered(.say(dentist)), .taken(garage), .refused(garage))
    #expect(late.state == .shown(.given(dentist)))
    #expect(after(.entered(.page(.home)), .failed, .entered(.say(garage))).orders.last == .load(.home))
  }

  @Test("an answer from a page that is gone, or before any page, changes nothing")
  func gone() {
    let left = after(.entered(.say(garage)), .loaded, .entered(.page(.memory)), .taken(garage))
    #expect(left.state == .loading(garage))
    #expect(left.orders.last == .nothing)
    #expect(after(.loaded, .failed, .lost, .retried, .returned, .taken(garage), .refused(garage)).state == .empty)
    #expect(after(.entered(.page(.home)), .failed, .failed, .lost).state == .unreachable(nil))
  }

  @Test("a place is a link and back, and no other link is one")
  func links() throws {
    #expect(Place.memory.link.absoluteString == "health:///memoire")
    #expect(Place(link: Place.memory.link) == .memory)
    #expect(Place(link: Place.home.link) == .home)
    #expect(Place(link: try #require(URL(string: "https://example.com/memoire"))) == nil)
    #expect(Place(link: try #require(URL(string: "health:///settings"))) == nil)
  }
}
