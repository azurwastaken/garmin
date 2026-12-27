import HealthCore
import SafariServices
import SwiftUI
import UIKit
import WebKit

/// The site full screen, signed in with the session of the Vault: in the app, and in the share sheet
final class WebController: UIViewController {
  private let server: Server
  private let changed: () -> Void
  private let changeAddress: () -> Void
  private let web: WKWebView
  private var pages = Pages()

  /// The one the web view's cookie is: the Vault's at the last page asked for, or what that page said.
  /// None until the first cookie is in place
  private var access: Access?
  /// The page still waiting for its cookie
  private var leaving: Task<Void, Never>?

  /// `changed`: a page has changed who is signed in. `changeAddress`: asked of « Health ne répond pas »
  init(_ server: Server, entering entrance: Entrance, changed: @escaping () -> Void, changeAddress: @escaping () -> Void) {
    self.server = server
    self.changed = changed
    self.changeAddress = changeAddress
    let settings = WKWebViewConfiguration()
    // An exercise's film plays in its page
    settings.allowsInlineMediaPlayback = true
    if Self.variant != nil {
      settings.userContentController.addUserScript(WKUserScript(source: Self.notes, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
    web = WKWebView(frame: .zero, configuration: settings)
    super.init(nibName: nil, bundle: nil)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = true
    NotificationCenter.default.addObserver(self, selector: #selector(keyboardMoves), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(keyboardStands), name: UIResponder.keyboardDidShowNotification, object: nil)
    enter(entrance)
  }

  @available(*, unavailable) required init?(coder _: NSCoder) { fatalError("made by code alone") }

  override func viewDidLoad() {
    super.viewDidLoad()
    // The page's own colour, until it is drawn
    view.backgroundColor = UIColor(Sky(at: .now).page)
    web.isOpaque = false
    web.backgroundColor = .clear
    web.frame = view.bounds
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(web)
  }

  private static let variant = ProcessInfo.processInfo.environment["VARIANT"]

  @objc private func keyboardMoves(_ note: Notification) {
    guard let screen = web.window?.screen, let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
    let covered = max(0, web.bounds.maxY - web.convert(end, from: screen.coordinateSpace).minY)
    if Self.variant == "early" {
      web.evaluateJavaScript("document.querySelector('#say')?.style.setProperty('--keyboard-inset', '\(covered)px')")
    }
    if Self.variant != nil { web.evaluateJavaScript("window.__note?.('will\(Int(covered))')") }
  }

  @objc private func keyboardStands(_: Notification) {
    if Self.variant != nil { web.evaluateJavaScript("window.__note?.('did')") }
  }

  private static let notes = """
    (() => {
      const v = visualViewport, log = []
      let page, t0 = 0, last = '', until = 0, timer = 0, running = false
      const rect = (e) => { if (!e) return '-'; const b = e.getBoundingClientRect(); return Math.round(b.top - v.offsetTop) + '/' + Math.round(b.bottom - v.offsetTop) }
      const state = () => {
        const s = document.querySelector('#say'), f = document.activeElement
        const css = (n) => s?.style.getPropertyValue(n) || '-'
        return `top${Math.round(v.offsetTop)} h${Math.round(v.height)} ih${innerHeight} y${Math.round(scrollY)} inset${css('--keyboard-inset')} kt${css('--keyboard-top')} sheet${rect(s)} at:${f?.getAttribute('aria-label') ?? f?.tagName}${rect(f)}`
      }
      const show = () => {
        timer = 0
        if (!page) {
          page = document.createElement('p')
          page.style.cssText = 'position:absolute;top:0;left:0;font-size:1px;white-space:nowrap;opacity:0.01'
          document.body.append(page)
        }
        page.textContent = 'LOG ' + log.join(' | ')
      }
      const note = (what) => {
        const now = state()
        if (what === 'f' && now === last) return
        last = now
        log.push(`${Math.round(performance.now() - t0)}ms ${what} ${now}`)
        timer ||= setTimeout(show, 400)
      }
      window.__note = note
      const frame = () => { note('f'); if (performance.now() < until) requestAnimationFrame(frame); else running = false }
      const watch = (what) => {
        t0 = performance.now(); until = t0 + 3000; note(what)
        if (!running) { running = true; requestAnimationFrame(frame) }
      }
      addEventListener('focusin', () => watch('FOCUS'), true)
      addEventListener('touchstart', () => watch('TOUCH'), true)
      v.addEventListener('resize', () => note('resize'))
      v.addEventListener('scroll', () => note('scroll'))
    })()
    """

  func enter(_ entrance: Entrance) {
    // Another host's page, over the site
    if presentedViewController is SFSafariViewController { dismiss(animated: false) }
    perform(pages.took(.entered(entrance)))
  }

  func returned() { perform(pages.took(.returned)) }

  /// Someone else signed in or out since this page was asked for: the page again, with what it was to be given
  func follow() {
    if kept != access { perform(pages.took(.lost)) }
  }

  /// The Vault's, read at each use: the share sheet and the widgets change it too
  private var kept: Access { (try? Vault.access()) ?? access ?? .signedOut(server) }

  private func perform(_ order: Pages.Order) {
    switch order {
    case .load(let place): leave { [server] web in web.load(URLRequest(url: server.at(place.rawValue), timeoutInterval: 15)) }
    case .reload: leave { web in web.reload() }
    // Given to a page about to be asked for again, it would be lost: it goes with the next one
    case .say(let say): if kept == access { give(say) } else { follow() }
    case .nothing: break
    }
    setNeedsUpdateContentUnavailableConfiguration()
  }

  /// One page asked for at a time, the last, once the web view has the cookie of the Vault
  private func leave(_ go: @escaping (WKWebView) -> Void) {
    let earlier = leaving
    earlier?.cancel()
    leaving = Task {
      await earlier?.value
      if Task.isCancelled { return }
      let wanted = kept
      if wanted != access {
        await bring(wanted)
        access = wanted
      }
      if !Task.isCancelled { go(web) }
    }
  }

  private func bring(_ wanted: Access) async {
    let jar = web.configuration.websiteDataStore.httpCookieStore
    for old in await jar.allCookies() where old.name == Session.name { await jar.deleteCookie(old) }
    if let cookie = wanted.session?.cookie { await jar.setCookie(cookie) }
  }

  /// A page has loaded: who it says is signed in, then what it is to be given
  private func heard(_ page: URL?) async {
    let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
    // Another page is on its way by now: that one will say
    if web.isLoading { return }
    let said = Access(server, page: page, cookies: cookies)
    if said != access {
      switch said {
      case .signedIn: Vault.keep(said)
      case .signedOut: if let refused = access?.session { Vault.signOut(refused) }
      }
      access = said
      changed()
    }
    perform(pages.took(.loaded))
  }

  private func give(_ say: Say) {
    Task {
      let arguments: [String: Any] = ["words": say.words ?? NSNull(), "photo": say.photo?.base64EncodedString() ?? NSNull()]
      let answer = try? await web.callAsyncJavaScript(
        "\(Self.script)\nreturn say(words, photo)", arguments: arguments, contentWorld: .defaultClient)
      perform(pages.took(answer as? Bool == true ? .taken(say) : .refused(say)))
    }
  }

  private static let script = Bundle.main.url(forResource: "say", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""

  // MARK: « Health ne répond pas »

  override func updateContentUnavailableConfiguration(using _: UIContentUnavailableConfigurationState) {
    guard case .unreachable = pages.state else {
      contentUnavailableConfiguration = nil
      web.isHidden = false
      return
    }
    var said = UIContentUnavailableConfiguration.empty()
    said.text = Refusal.unreachable.words
    said.button = .borderedProminent()
    said.button.title = "Réessayer"
    said.buttonProperties.primaryAction = UIAction { [unowned self] _ in perform(pages.took(.retried)) }
    said.secondaryButton = .plain()
    said.secondaryButton.title = "Changer d’adresse"
    said.secondaryButtonProperties.primaryAction = UIAction { [unowned self] _ in changeAddress() }
    contentUnavailableConfiguration = said
    web.isHidden = true
  }
}

extension WebController: WKNavigationDelegate {
  func webView(_ web: WKWebView, didFinish _: WKNavigation!) {
    let page = web.url
    Task { await heard(page) }
  }

  /// A server that is down answers through its proxy, 502: no page to show
  func webView(_: WKWebView, decidePolicyFor answer: WKNavigationResponse) async -> WKNavigationResponsePolicy {
    guard answer.isForMainFrame, let status = (answer.response as? HTTPURLResponse)?.statusCode, status >= 500 else { return .allow }
    perform(pages.took(.failed))
    return .cancel
  }

  func webView(_: WKWebView, didFail _: WKNavigation!, withError error: any Error) { failed(error as NSError) }
  func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError error: any Error) { failed(error as NSError) }

  private func failed(_ error: NSError) {
    // A page replaced by the next one, or one refused above, is no failure
    let interrupted = error.domain == "WebKitErrorDomain" && error.code == 102
    if error.code != NSURLErrorCancelled, !interrupted { perform(pages.took(.failed)) }
  }

  func webViewWebContentProcessDidTerminate(_: WKWebView) { perform(pages.took(.lost)) }
}

extension WebController: WKUIDelegate {
  /// A link to a new window: another site's opens over this one, this one's in place
  func webView(
    _: WKWebView, createWebViewWith _: WKWebViewConfiguration, for link: WKNavigationAction, windowFeatures _: WKWindowFeatures
  ) -> WKWebView? {
    guard let url = link.request.url else { return nil }
    if server.holds(url) {
      web.load(link.request)
    } else if ["http", "https"].contains(url.scheme) {
      present(SFSafariViewController(url: url), animated: true)
    }
    return nil
  }

  func webView(_: WKWebView, runJavaScriptConfirmPanelWithMessage question: String, initiatedByFrame _: WKFrameInfo) async -> Bool {
    await withCheckedContinuation { answer in
      let alert = UIAlertController(title: nil, message: question, preferredStyle: .alert)
      alert.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in answer.resume(returning: false) })
      alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in answer.resume(returning: true) })
      present(alert, animated: true)
    }
  }
}
