import Foundation

public struct HeartRateSample: Codable, Equatable, Identifiable, Sendable {
    public let id: UUID
    public let recordedAtMs: Int64
    public let bpm: Int

    public init(id: UUID = UUID(), recordedAtMs: Int64, bpm: Int) {
        self.id = id
        self.recordedAtMs = recordedAtMs
        self.bpm = bpm
    }
}

public enum HeartRateMeasurement {
    public static func bpm(from data: Data) -> Int? {
        let bytes = Array(data)
        guard bytes.count >= 2 else { return nil }

        let flags = bytes[0]
        if flags & 0x04 != 0 && flags & 0x02 == 0 { return nil }
        if flags & 0x01 == 0 {
            return bytes[1] > 0 ? Int(bytes[1]) : nil
        }

        guard bytes.count >= 3 else { return nil }
        let bpm = Int(bytes[1]) | Int(bytes[2]) << 8
        return bpm > 0 ? bpm : nil
    }
}
