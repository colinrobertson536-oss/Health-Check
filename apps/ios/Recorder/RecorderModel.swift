import Combine
import CoreBluetooth
import Foundation
import RecorderCore

@MainActor
final class RecorderModel: NSObject, ObservableObject {
    struct Band: Identifiable {
        let id: UUID
        let name: String
    }

    struct Capture: Codable {
        let ownerKey: String
        let bandId: UUID
        let bandName: String
        let startedAt: Date
    }

    @Published private(set) var account: RecorderAccount?
    @Published private(set) var capture: Capture?
    @Published private(set) var bands: [Band] = []
    @Published private(set) var latest: HeartRateSample?
    @Published private(set) var pendingCount = 0
    @Published private(set) var isDiscovering = false
    @Published private(set) var isSigningIn = false
    @Published private(set) var isSyncing = false
    @Published private(set) var needsSignIn = false
    @Published private(set) var bluetoothStatus = "Enable Heart Rate Broadcast in the WHOOP app."
    @Published private(set) var syncStatus: String?

    private static let heartRate = CBUUID(string: "180D")
    private static let measurement = CBUUID(string: "2A37")
    private static let captureKey = "active-heart-rate-recording"
    private static let databaseURL = URL.applicationSupportDirectory
        .appending(path: "HealthCheckRecorder").appending(path: "recordings.sqlite3")
    private static let storageUnavailable = "Phone storage is unavailable. Unlock your iPhone and check free space."

    private var store: RecordingStore?
    private let api = RecorderAPI()
    private var central: CBCentralManager?
    private var peripheral: CBPeripheral?
    private var found: [UUID: CBPeripheral] = [:]
    private var discoveryTimer: Task<Void, Never>?

    override init() {
        super.init()

        do { account = try SessionKeychain.load() }
        catch { syncStatus = error.localizedDescription }
        if let data = UserDefaults.standard.data(forKey: Self.captureKey) {
            capture = try? JSONDecoder().decode(Capture.self, from: data)
        }
        restoreStorage()
    }

    func restoreStorage() {
        guard store == nil else { return }
        do {
            store = try RecordingStore(at: Self.databaseURL)
            refreshQueueCount()
            if capture != nil {
                bluetoothStatus = "Restoring the WHOOP connection…"
                restoreConnection(using: bluetoothManager())
            } else {
                bluetoothStatus = "Enable Heart Rate Broadcast in the WHOOP app."
            }
        } catch {
            bluetoothStatus = Self.storageUnavailable
        }
    }

    func signIn(address: String, email: String, password: String) async {
        guard !isSigningIn, !isSyncing else { return }
        isSigningIn = true
        syncStatus = nil
        do {
            let origin = try RecorderAPI.origin(from: address)
            let session = try await api.signIn(origin: origin, email: email, password: password)
            if let capture, capture.ownerKey != session.ownerKey {
                syncStatus = "Sign back into the account that started this recording."
            } else {
                try SessionKeychain.save(session)
                account = session
                needsSignIn = false
                refreshQueueCount()
            }
        } catch {
            syncStatus = error.localizedDescription
        }
        isSigningIn = false
        await syncPending()
    }

    func signOut() {
        guard capture == nil, !isSyncing else { return }
        stopDiscovery()
        bands.removeAll()
        found.removeAll()
        do {
            try SessionKeychain.clear()
            account = nil
            needsSignIn = false
            syncStatus = nil
            pendingCount = 0
        } catch {
            syncStatus = error.localizedDescription
        }
    }

    func syncPending() async {
        guard !isSigningIn, !isSyncing, !needsSignIn, let account, let store, pendingCount > 0 else { return }
        isSyncing = true
        syncStatus = nil
        defer { isSyncing = false }
        do {
            while !Task.isCancelled {
                let samples = try store.pending(owner: account.ownerKey)
                if samples.isEmpty {
                    syncStatus = "Readings synced to Health Check."
                    break
                }
                try await api.upload(samples, account: account)
                try store.acknowledge(samples, owner: account.ownerKey)
                refreshQueueCount()
            }
        } catch RecorderAPIError.unauthorized {
            needsSignIn = true
            syncStatus = "Sign in again to sync the readings saved on this iPhone."
        } catch {
            if !Task.isCancelled {
                syncStatus = "Upload paused. Readings are saved on this iPhone. \(error.localizedDescription)"
            }
        }
    }

    func findBands() {
        guard store != nil, account != nil, capture == nil else { return }
        stopDiscovery()
        bands.removeAll()
        found.removeAll()
        isDiscovering = true
        let manager = bluetoothManager()
        if manager.state == .poweredOn {
            startDiscovery(using: manager)
        } else if manager.state == .unknown || manager.state == .resetting {
            bluetoothStatus = "Starting Bluetooth…"
        } else {
            centralManagerDidUpdateState(manager)
        }
    }

    func stopDiscovery() {
        discoveryTimer?.cancel()
        discoveryTimer = nil
        if isDiscovering {
            central?.stopScan()
            isDiscovering = false
        }
    }

    func startRecording(with band: Band) {
        guard let account, let peer = found[band.id], let central, central.state == .poweredOn,
              store != nil, capture == nil else { return }
        let recording = Capture(ownerKey: account.ownerKey, bandId: band.id, bandName: band.name, startedAt: Date())
        guard let data = try? JSONEncoder().encode(recording) else {
            bluetoothStatus = "Could not start a new recording."
            return
        }
        stopDiscovery()
        bands.removeAll()
        found.removeAll()
        UserDefaults.standard.set(data, forKey: Self.captureKey)
        capture = recording
        latest = nil
        bluetoothStatus = "Connecting to \(band.name)…"
        use(peer, with: central)
    }

    func stopRecording() {
        finishRecording("Recording stopped.")
    }

    private func refreshQueueCount() {
        guard let account, let store else { return }
        if let count = try? store.pendingCount(owner: account.ownerKey) { pendingCount = count }
    }

    private func bluetoothManager() -> CBCentralManager {
        if let central { return central }
        let manager = CBCentralManager(delegate: self, queue: .main, options: [
            CBCentralManagerOptionRestoreIdentifierKey: "health-check-heart-rate",
            CBCentralManagerOptionShowPowerAlertKey: false,
        ])
        central = manager
        return manager
    }

    private func startDiscovery(using manager: CBCentralManager) {
        for peer in manager.retrieveConnectedPeripherals(withServices: [Self.heartRate]) {
            show(peer, name: peer.name)
        }
        bluetoothStatus = "Looking for nearby heart-rate monitors…"
        manager.scanForPeripherals(withServices: nil)
        discoveryTimer?.cancel()
        discoveryTimer = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(12)) }
            catch { return }
            guard let self else { return }
            stopDiscovery()
            bluetoothStatus = bands.isEmpty
                ? "Keep the band nearby and check Heart Rate Broadcast in the WHOOP app."
                : "Select your WHOOP to start recording."
        }
    }

    private func show(_ peer: CBPeripheral, name: String?) {
        if let index = bands.firstIndex(where: { $0.id == peer.identifier }) {
            if let name, name != bands[index].name { bands[index] = Band(id: peer.identifier, name: name) }
        } else {
            bands.append(Band(id: peer.identifier, name: name ?? "Heart-rate monitor"))
        }
        found[peer.identifier] = peer
    }

    private func restoreConnection(using manager: CBCentralManager) {
        guard manager.state == .poweredOn, let capture, store != nil else { return }
        if let peer = peripheral ?? manager.retrievePeripherals(withIdentifiers: [capture.bandId]).first {
            use(peer, with: manager)
        } else {
            manager.scanForPeripherals(withServices: [Self.heartRate])
        }
    }

    private func use(_ peer: CBPeripheral, with manager: CBCentralManager, delay: TimeInterval = 0) {
        manager.stopScan()
        peripheral = peer
        peer.delegate = self
        if peer.state == .connected {
            peer.discoverServices([Self.heartRate])
        } else if peer.state == .disconnected {
            manager.connect(peer, options: [
                CBConnectPeripheralOptionEnableAutoReconnect: true,
                CBConnectPeripheralOptionStartDelayKey: delay,
            ])
        }
    }

    private func reconnectAfterServiceError(_ peer: CBPeripheral) {
        guard let central, central.state == .poweredOn, store != nil else { return }
        latest = nil
        bluetoothStatus = "Reconnecting to the heart-rate service…"
        if peer.state == .connected {
            central.cancelPeripheralConnection(peer)
        } else {
            use(peer, with: central, delay: 3)
        }
    }

    private func resetDiscovery(_ message: String) {
        stopDiscovery()
        peripheral = nil
        bands.removeAll()
        found.removeAll()
        latest = nil
        bluetoothStatus = message
    }

    private func finishRecording(_ message: String) {
        capture = nil
        UserDefaults.standard.removeObject(forKey: Self.captureKey)
        stopDiscovery()
        central?.stopScan()
        if let peripheral { central?.cancelPeripheralConnection(peripheral) }
        peripheral = nil
        latest = nil
        bluetoothStatus = message
    }
}

extension RecorderModel: @preconcurrency CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        switch manager.state {
        case .poweredOn:
            if capture != nil { restoreConnection(using: manager) }
            else if isDiscovering { startDiscovery(using: manager) }
        case .unauthorized:
            resetDiscovery("Allow this app to use Bluetooth in iPhone Settings.")
        case .poweredOff:
            resetDiscovery("Turn on Bluetooth to connect to WHOOP.")
        case .unsupported:
            resetDiscovery("Bluetooth heart-rate recording requires a physical iPhone.")
        case .resetting:
            resetDiscovery("Waiting for Bluetooth…")
        case .unknown:
            bluetoothStatus = "Waiting for Bluetooth…"
        @unknown default:
            resetDiscovery("Bluetooth is unavailable.")
        }
    }

    func centralManager(_ manager: CBCentralManager, willRestoreState dict: [String: Any]) {
        let restored = dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral] ?? []
        for peer in restored {
            if peer.identifier == capture?.bandId {
                peripheral = peer
                peer.delegate = self
            } else {
                manager.cancelPeripheralConnection(peer)
            }
        }
    }

    func centralManager(_ manager: CBCentralManager, didDiscover peer: CBPeripheral,
                        advertisementData: [String: Any], rssi: NSNumber) {
        if let capture {
            if peer.identifier == capture.bandId, store != nil { use(peer, with: manager) }
            return
        }
        guard isDiscovering, advertisementData[CBAdvertisementDataIsConnectable] as? Bool != false else { return }
        let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peer.name
        let services = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
        guard services.contains(Self.heartRate) || name?.localizedCaseInsensitiveContains("WHOOP") == true else { return }
        show(peer, name: name)
    }

    func centralManager(_ manager: CBCentralManager, didConnect peer: CBPeripheral) {
        guard capture?.bandId == peer.identifier, store != nil else {
            manager.cancelPeripheralConnection(peer)
            return
        }
        bluetoothStatus = "Reading the heart-rate service…"
        peer.discoverServices([Self.heartRate])
    }

    func centralManager(_ manager: CBCentralManager, didFailToConnect peer: CBPeripheral, error: Error?) {
        guard capture?.bandId == peer.identifier, store != nil, manager.state == .poweredOn else { return }
        latest = nil
        bluetoothStatus = "Waiting for WHOOP to reconnect…"
        use(peer, with: manager, delay: 5)
    }

    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral peer: CBPeripheral,
                        timestamp: CFAbsoluteTime, isReconnecting: Bool, error: Error?) {
        guard capture?.bandId == peer.identifier, store != nil, manager.state == .poweredOn else { return }
        latest = nil
        bluetoothStatus = "Connection paused. Reconnecting when WHOOP is nearby…"
        if !isReconnecting { use(peer, with: manager, delay: 3) }
    }
}

extension RecorderModel: @preconcurrency CBPeripheralDelegate {
    func peripheral(_ peer: CBPeripheral, didDiscoverServices error: Error?) {
        guard capture?.bandId == peer.identifier, store != nil else { return }
        if error != nil {
            reconnectAfterServiceError(peer)
            return
        }
        guard let service = peer.services?.first(where: { $0.uuid == Self.heartRate }) else {
            finishRecording("Turn on Heart Rate Broadcast in WHOOP and restart recording.")
            return
        }
        peer.discoverCharacteristics([Self.measurement], for: service)
    }

    func peripheral(_ peer: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard capture?.bandId == peer.identifier, service.uuid == Self.heartRate, store != nil else { return }
        if error != nil {
            reconnectAfterServiceError(peer)
            return
        }
        guard let characteristic = service.characteristics?.first(where: { $0.uuid == Self.measurement }),
              characteristic.properties.contains(.notify) || characteristic.properties.contains(.indicate) else {
            finishRecording("This monitor did not provide a heart-rate measurement.")
            return
        }
        if characteristic.isNotifying {
            bluetoothStatus = "Recording"
        } else {
            peer.setNotifyValue(true, for: characteristic)
        }
    }

    func peripheral(_ peer: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard capture?.bandId == peer.identifier, characteristic.uuid == Self.measurement, store != nil else { return }
        guard error == nil, characteristic.isNotifying else {
            reconnectAfterServiceError(peer)
            return
        }
        bluetoothStatus = "Recording"
    }

    func peripheral(_ peer: CBPeripheral, didModifyServices invalidatedServices: [CBService]) {
        guard capture?.bandId == peer.identifier, store != nil,
              invalidatedServices.contains(where: { $0.uuid == Self.heartRate }) else { return }
        latest = nil
        bluetoothStatus = "Refreshing the heart-rate service…"
        peer.discoverServices([Self.heartRate])
    }

    func peripheral(_ peer: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard let capture, capture.bandId == peer.identifier, characteristic.uuid == Self.measurement,
              error == nil, let data = characteristic.value, let bpm = HeartRateMeasurement.bpm(from: data),
              let store else { return }
        let sample = HeartRateSample(recordedAtMs: Int64(Date().timeIntervalSince1970 * 1000), bpm: bpm)
        do {
            try store.append(sample, owner: capture.ownerKey)
            latest = sample
            if account?.ownerKey == capture.ownerKey { pendingCount += 1 }
        } catch {
            self.store = nil
            central?.cancelPeripheralConnection(peer)
            resetDiscovery(Self.storageUnavailable)
        }
    }
}
