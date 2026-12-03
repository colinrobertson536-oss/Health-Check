import RecorderCore
import SwiftUI
import UIKit

@main
struct HealthCheckRecorderApp: App {
    @StateObject private var model = RecorderModel()

    var body: some Scene {
        WindowGroup {
            RecorderScreen(model: model)
                .tint(.teal)
        }
    }
}

private struct RecorderScreen: View {
    @ObservedObject var model: RecorderModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var address = ""
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        NavigationStack {
            Form {
                reading
                if model.account != nil || model.capture != nil {
                    recording
                }
                if let account = model.account {
                    syncSection(account)
                }
                if model.account == nil || model.needsSignIn {
                    signIn
                }
            }
            .navigationTitle("Health Check")
        }
        .task(id: scenePhase == .active ? model.account?.ownerKey : nil) {
            guard scenePhase == .active, model.account != nil else { return }
            while !Task.isCancelled {
                await model.syncPending()
                do { try await Task.sleep(for: .seconds(60)) }
                catch { break }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { model.stopDiscovery() }
            if phase == .active { model.restoreStorage() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.protectedDataDidBecomeAvailableNotification)) { _ in
            model.restoreStorage()
        }
        .onChange(of: model.needsSignIn) { _, required in
            if required, let account = model.account {
                address = account.origin.absoluteString
                email = account.email
            }
        }
    }

    private var reading: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let bpm = recentBPM(at: context.date)
            VStack(alignment: .leading, spacing: 10) {
                Label("Live heart rate", systemImage: "heart.text.clipboard")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.white.opacity(0.8))
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(bpm.map(String.init) ?? "—")
                        .font(.system(size: 58, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.6)
                    Text("bpm")
                        .font(.body.monospaced())
                        .foregroundStyle(.white.opacity(0.8))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(bpm.map { "\($0) beats per minute" } ?? "Waiting for heart rate")
                Text(model.bluetoothStatus)
                    .font(.footnote)
                    .foregroundStyle(.white.opacity(0.8))
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
            .background(Color(red: 0.06, green: 0.14, blue: 0.20), in: .rect(cornerRadius: 18))
        }
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
    }

    private var recording: some View {
        Section("WHOOP") {
            if let capture = model.capture {
                LabeledContent("Monitor", value: capture.bandName)
                LabeledContent("Started") {
                    Text(capture.startedAt, style: .time)
                }
                Button("Stop recording", role: .destructive) {
                    model.stopRecording()
                    Task { await model.syncPending() }
                }
            } else {
                Button {
                    model.findBands()
                } label: {
                    Label(model.isDiscovering ? "Looking for WHOOP…" : "Find WHOOP",
                          systemImage: "dot.radiowaves.left.and.right")
                }
                .disabled(model.isDiscovering)
                ForEach(model.bands) { band in
                    Button {
                        model.startRecording(with: band)
                    } label: {
                        LabeledContent(band.name, value: "Record")
                    }
                    .accessibilityLabel("Record with \(band.name)")
                }
            }
        }
    }

    private func syncSection(_ account: RecorderAccount) -> some View {
        Section("Sync") {
            LabeledContent("Queued readings", value: model.pendingCount.formatted())
                .monospacedDigit()
            if let status = model.syncStatus {
                Text(status)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Button(model.isSyncing ? "Syncing…" : "Sync now") {
                Task { await model.syncPending() }
            }
            .disabled(model.isSyncing || model.needsSignIn || model.pendingCount == 0)
            Link("View recordings on Health Check", destination: account.origin.appendingPathComponent("heart"))
            if model.capture == nil {
                Button("Sign out") { model.signOut() }
                    .disabled(model.isSyncing || model.isSigningIn)
            }
        }
    }

    private var signIn: some View {
        Section("Health Check account") {
            TextField("Server address", text: $address, prompt: Text("https://your-health-check-site"))
                .textContentType(.URL)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            TextField("Email", text: $email)
                .keyboardType(.emailAddress)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            SecureField("Password", text: $password)
                .textContentType(.password)
            Button(model.isSigningIn ? "Signing in…" : "Sign in") {
                let enteredPassword = password
                password = ""
                let enteredEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
                let server = address
                Task { await model.signIn(address: server, email: enteredEmail, password: enteredPassword) }
            }
            .disabled(model.isSigningIn || address.isEmpty || email.isEmpty || password.isEmpty)
            if model.account == nil, let status = model.syncStatus {
                Text(status)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private func recentBPM(at date: Date) -> Int? {
        guard let sample = model.latest else { return nil }
        let age = date.timeIntervalSince1970 * 1000 - Double(sample.recordedAtMs)
        return (0..<10_000).contains(age) ? sample.bpm : nil
    }
}
