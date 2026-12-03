import Foundation
import RecorderCore
import XCTest

final class RecorderCoreTests: XCTestCase {
    func testHeartRateMeasurement() {
        XCTAssertEqual(HeartRateMeasurement.bpm(from: Data([0, 73])), 73)
        XCTAssertEqual(HeartRateMeasurement.bpm(from: Data([1, 44, 1])), 300)
        XCTAssertEqual(HeartRateMeasurement.bpm(from: Data([0x06, 78])), 78)
        XCTAssertNil(HeartRateMeasurement.bpm(from: Data([0x04, 78])))
        XCTAssertNil(HeartRateMeasurement.bpm(from: Data([1, 44])))
        XCTAssertNil(HeartRateMeasurement.bpm(from: Data([0, 0])))
    }

    func testPendingSamplesSurviveReopenAndAcknowledgementIsOwnerScoped() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("recordings.sqlite3")
        let first = HeartRateSample(recordedAtMs: 1800000000001, bpm: 71)
        let second = HeartRateSample(recordedAtMs: 1800000001390, bpm: 76)
        do {
            let queue = try RecordingStore(at: url)
            try queue.append(second, owner: "account A")
            try queue.append(first, owner: "account A")
            try queue.append(first, owner: "account B")
        }

        let reopened = try RecordingStore(at: url)
        XCTAssertEqual(try reopened.pending(owner: "account A"), [first, second])
        try reopened.acknowledge([first], owner: "account A")
        XCTAssertEqual(try reopened.pending(owner: "account A"), [second])
        XCTAssertEqual(try reopened.pending(owner: "account B"), [first])
    }

    func testServerURLDoesNotAcceptPathsOrInsecureRemoteOrigins() throws {
        XCTAssertEqual(try RecorderAPI.origin(from: " HTTPS://EXAMPLE.COM:443/ ").absoluteString, "https://example.com")
        XCTAssertEqual(try RecorderAPI.origin(from: "http://127.0.0.1:3000").absoluteString, "http://127.0.0.1:3000")
        XCTAssertThrowsError(try RecorderAPI.origin(from: "http://example.com"))
        XCTAssertThrowsError(try RecorderAPI.origin(from: "https://example.com/other"))
        XCTAssertThrowsError(try RecorderAPI.origin(from: "https://login@example.com"))
    }
}
