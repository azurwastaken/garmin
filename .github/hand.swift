import AppKit

// hand type <words>: the words typed, then Return
// hand pull <x> <y> <picture>: two fingers pull the page under (x, y) down, held while the screen is
//   photographed, then let go
// hand down <x> <y> <picture>: the same the other way, 300 points down the page
func wait(_ seconds: Double) { Thread.sleep(forTimeInterval: seconds) }

func picture(_ path: String) {
  let shot = Process()
  shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  shot.arguments = ["-x", path]
  try? shot.run()
  shot.waitUntilExit()
}

let given = CommandLine.arguments
switch given[1] {
case "type":
  for letter in given[2] + "\r" {
    var units = Array(String(letter).utf16)
    for down in [true, false] {
      let key = CGEvent(keyboardEventSource: nil, virtualKey: letter == "\r" ? 36 : 0, keyDown: down)!
      if letter != "\r" { key.keyboardSetUnicodeString(stringLength: units.count, unicodeString: &units) }
      key.post(tap: .cghidEventTap)
      wait(0.02)
    }
  }
case "pull", "down":
  let at = CGPoint(x: Double(given[2])!, y: Double(given[3])!)
  CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: at, mouseButton: .left)!.post(tap: .cghidEventTap)
  wait(0.3)
  func wheel(_ by: Int32, _ phase: Int64) {
    let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: by, wheel2: 0, wheel3: 0)!
    event.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    event.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
    event.location = at
    event.post(tap: .cghidEventTap)
  }
  let by: Int32 = given[1] == "pull" ? 40 : -20
  wheel(by, 1)
  for _ in 0..<(given[1] == "pull" ? 30 : 15) { wheel(by, 2); wait(0.016) }
  wait(0.12)
  picture(given[4])
  wheel(0, 4)
  wait(1.2)
default: print("PROBE nothing to do")
}
