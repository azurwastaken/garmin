# Health on an iPhone

The site in a full-screen web view, and around it what a site cannot do on an iPhone:

- widgets on the home and the lock screen: the day as the server says it, over the landscape of the
  hour, with Paris's weather, and what is to remember, ticked in place;
- a notification at the hour of each dated thing to remember, with « C'est fait »;
- « Dis-moi », « Retiens », « Un café » and « Ma journée » by Siri, the Action button or Control
  Centre;
- a photo, a link or words shared from any app into « Dis-moi ».

The pages stay the site's: nothing is drawn twice. The app asks for the server's address once, signs
in with the site's own login page, and keeps the session in the phone's Keychain, where its
extensions read it. It talks to that server, and asks [Open-Meteo](https://open-meteo.com) for
Paris's weather (CC BY 4.0), telling it nothing else. The phone's position is asked by the site's own
settings alone, for the weather of a run, and rounded there before it leaves the phone.

## Where things are

| Folder               | What it holds                                                                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Core/`              | what the app decides, without Apple's frameworks: who is signed in, what a widget says and when, the reminders, the life of the web view. Tested on any machine with Swift: `swift test --package-path ios/Core` |
| `Shared/`            | what the app and its two extensions share: the Keychain, the last reading, the notifications, the intents, the widget's drawing                                                                                  |
| `App/`               | the web view, the address's screen, Siri's phrases                                                                                                                                                               |
| `Widgets/`, `Share/` | the two extensions                                                                                                                                                                                               |
| `Tests/`, `UITests/` | run in the simulator: the first inside the app, the second by hand on its screen                                                                                                                                 |

`Core/Tests/HealthCoreTests/Answers` is the server's own JSON, written by `src/api/iphone.test.ts`:
a changed answer fails there first, then in Swift. `weather.json` alone is Open-Meteo's, asked by
hand. The landscapes and the typefaces are the site's
(`public/`); `scripts/ios-fonts.py` cuts the four weights in `Fonts/` from them.

## Building it

There is no Xcode project in git: [XcodeGen](https://github.com/yonaskolb/XcodeGen) writes it from
`project.yml`. On a Mac with Xcode 26:

```sh
mise install xcodegen
xcodegen --spec ios/project.yml
open ios/Health.xcodeproj
```

Without a Mac, a push that touches the app builds it and uses it in a simulator on GitHub's
(`.github/workflows/ios.yml`), over made-up data; its pictures are the run's artifact `pictures`.

## On one's own iPhone

The app is built for its owner, not for the App Store. `APP_ID`, in `project.yml`, is the one name to
change. In Xcode, choose a team for the app and its two extensions, plug the iPhone in and run:
Xcode registers the names and the app group by itself. With a paid Apple developer account it lasts a
year, or goes to TestFlight; with a free one it must be installed again every seven days.
