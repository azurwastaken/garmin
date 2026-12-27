// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "HealthCore",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "HealthCore", targets: ["HealthCore"])],
  targets: [
    .target(name: "HealthCore"),
    // Answers: the server's own JSON, written by src/api/iphone.test.ts, and Open-Meteo's, weather.json
    .testTarget(name: "HealthCoreTests", dependencies: ["HealthCore"], resources: [.copy("Answers")]),
  ]
)
