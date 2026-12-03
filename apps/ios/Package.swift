// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "HealthCheckRecorderCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "RecorderCore", targets: ["RecorderCore"])],
    targets: [
        .target(name: "RecorderCore", linkerSettings: [.linkedLibrary("sqlite3")]),
        .testTarget(name: "RecorderCoreTests", dependencies: ["RecorderCore"])
    ]
)
