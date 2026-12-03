import Foundation
import SQLite3

private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

public final class RecordingStore {
    public struct StorageError: Error {
        public let message: String
    }

    private let database: OpaquePointer

    public init(at url: URL) throws {
        var directory = url.deletingLastPathComponent()
        let files = FileManager.default
        try files.createDirectory(at: directory, withIntermediateDirectories: true)
        #if os(iOS)
        try files.setAttributes(
            [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
            ofItemAtPath: directory.path
        )
        #endif
        var resources = URLResourceValues()
        resources.isExcludedFromBackup = true
        try directory.setResourceValues(resources)

        var handle: OpaquePointer?
        let openFlags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE
        #if os(iOS)
        let protection = SQLITE_OPEN_FILEPROTECTION_COMPLETEUNTILFIRSTUSERAUTHENTICATION
        #else
        let protection: Int32 = 0
        #endif
        guard sqlite3_open_v2(url.path, &handle, openFlags | protection, nil) == SQLITE_OK,
              let handle else {
            if let handle { sqlite3_close(handle) }
            throw StorageError(message: "Could not open the recording database.")
        }
        database = handle
        sqlite3_busy_timeout(handle, 5000)
        try execute("""
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = FULL;
            CREATE TABLE IF NOT EXISTS pending_samples (
                owner TEXT NOT NULL,
                id TEXT NOT NULL,
                recorded_at_ms INTEGER NOT NULL,
                bpm INTEGER NOT NULL,
                PRIMARY KEY (owner, id)
            );
            CREATE INDEX IF NOT EXISTS pending_samples_owner_time
                ON pending_samples (owner, recorded_at_ms, id);
            """)
    }

    deinit { sqlite3_close(database) }

    public func append(_ sample: HeartRateSample, owner: String) throws {
        try statement("INSERT INTO pending_samples (owner, id, recorded_at_ms, bpm) VALUES (?, ?, ?, ?)") { query in
            try bind(owner, to: 1, in: query)
            try bind(sample.id.uuidString, to: 2, in: query)
            guard sqlite3_bind_int64(query, 3, sample.recordedAtMs) == SQLITE_OK,
                  sqlite3_bind_int64(query, 4, Int64(sample.bpm)) == SQLITE_OK,
                  sqlite3_step(query) == SQLITE_DONE else { throw storageError }
        }
    }

    public func pending(owner: String) throws -> [HeartRateSample] {
        try statement("""
            SELECT id, recorded_at_ms, bpm FROM pending_samples
            WHERE owner = ? ORDER BY recorded_at_ms, id LIMIT 500
            """) { query in
            try bind(owner, to: 1, in: query)
            var samples: [HeartRateSample] = []
            var result = sqlite3_step(query)
            while result == SQLITE_ROW {
                guard let rawId = sqlite3_column_text(query, 0),
                      let id = UUID(uuidString: String(cString: rawId)) else {
                    throw StorageError(message: "Invalid queued sample ID.")
                }
                samples.append(HeartRateSample(
                    id: id, recordedAtMs: sqlite3_column_int64(query, 1), bpm: Int(sqlite3_column_int64(query, 2))
                ))
                result = sqlite3_step(query)
            }
            guard result == SQLITE_DONE else { throw storageError }
            return samples
        }
    }

    public func pendingCount(owner: String) throws -> Int {
        try statement("SELECT count(*) FROM pending_samples WHERE owner = ?") { query in
            try bind(owner, to: 1, in: query)
            guard sqlite3_step(query) == SQLITE_ROW else { throw storageError }
            return Int(sqlite3_column_int64(query, 0))
        }
    }

    public func acknowledge(_ samples: [HeartRateSample], owner: String) throws {
        try execute("BEGIN IMMEDIATE")
        do {
            try statement("DELETE FROM pending_samples WHERE owner = ? AND id = ?") { query in
                for sample in samples {
                    try bind(owner, to: 1, in: query)
                    try bind(sample.id.uuidString, to: 2, in: query)
                    guard sqlite3_step(query) == SQLITE_DONE,
                          sqlite3_reset(query) == SQLITE_OK else { throw storageError }
                }
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }

    private var storageError: StorageError {
        StorageError(message: String(cString: sqlite3_errmsg(database)))
    }

    private func execute(_ sql: String) throws {
        guard sqlite3_exec(database, sql, nil, nil, nil) == SQLITE_OK else { throw storageError }
    }

    private func statement<T>(_ sql: String, _ operation: (OpaquePointer) throws -> T) throws -> T {
        var query: OpaquePointer?
        guard sqlite3_prepare_v2(database, sql, -1, &query, nil) == SQLITE_OK,
              let query else { throw storageError }
        defer { sqlite3_finalize(query) }
        return try operation(query)
    }

    private func bind(_ value: String, to index: Int32, in query: OpaquePointer) throws {
        guard sqlite3_bind_text(query, index, value, -1, transient) == SQLITE_OK else { throw storageError }
    }
}
