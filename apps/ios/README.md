# Health Check iPhone recorder

Record the heart-rate readings that a WHOOP band broadcasts over Bluetooth. The iPhone timestamps each reading when it arrives and saves it before upload. The phone can collect readings with its screen locked and without an internet connection while the band remains connected. [WHOOP Bluetooth broadcast](https://developer.whoop.com/docs/developing/support/) · [Apple Core Bluetooth background processing](https://developer.apple.com/library/archive/documentation/NetworkingInternetWeb/Conceptual/CoreBluetooth_concepts/CoreBluetoothBackgroundProcessingForIOSApps/PerformingTasksWhileYourAppIsInTheBackground.html)

## Install

1. Use a Mac with Xcode 16 or later and an iPhone running iOS 17 or later. Open `HealthCheckRecorder.xcodeproj` in Xcode.
2. Connect and unlock the iPhone. In the app target's **Signing & Capabilities**, select your Apple Developer or Personal Team. Select your iPhone as the run destination and choose **Product → Run**. If Xcode prompts for Developer Mode, follow the instructions on the iPhone. [Running an app on a physical device](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
3. In the recorder, enter the HTTPS address of your Health Check deployment and sign in with your Health Check email and password. For the hosted Health Check instance, use `https://health-check-5ny9.vercel.app`.

Apple Personal Team provisioning expires after seven days. Run the app again from Xcode to renew the installation. [Apple developer account options](https://developer.apple.com/help/account/basics/about-your-developer-account/)

For a self-hosted installation, deploy this revision of the web app, apply the included Drizzle migration, and use an HTTPS origin reachable from the phone. Docker Compose applies the migration during app startup.

## Record and sync

1. In the WHOOP app, open **Device Settings → Status** and turn on **Heart Rate Broadcast**. [WHOOP device settings](https://support.whoop.com/s/article/Navigating-the-WHOOP-Mobile-App?language=en_US)
2. In the recorder, tap **Find WHOOP**, grant Bluetooth access, and select your band. Wait for a BPM value before locking your iPhone. Keep the phone within Bluetooth range during the recording.
3. Reopen the recorder to upload readings. You can tap **Sync now** to retry or **Stop recording** when you finish. In Health Check, open **Heart → Recorded heart rate** to visit a 15-minute window or download the full selected day with **Download day CSV**. The chart shows local time and the CSV uses UTC.

Uploads run while the recorder is open and use batches of up to 500 readings. A failed upload leaves the readings on the phone for retry under the same account. If your sign-in expires, sign back in to resume sync. Force-quitting interrupts capture until you open the recorder again. Bluetooth timing varies, and gaps in the chart mark time without samples. [Bluetooth Heart Rate Service](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html)

For a battery check, record on your iPhone with the screen locked for part of a shift, then compare the band's battery level and the iPhone's battery activity before and after. WHOOP reports higher battery use with continuous Heart Rate Broadcast. [WHOOP battery guidance](https://support.whoop.com/s/article/Sensor-Battery-Drains-Too-Quickly?language=en_US)

## Upload and download API

The recorder uses your Health Check session. It stores the session in iPhone Keychain and keeps pending readings in its local database until the server confirms receipt.

- `POST /api/heart-rate/samples` takes a JSON object with a `samples` array of up to 500 items. Each item has a UUID `id`, an integer `recordedAtMs` in Unix milliseconds, and an integer `bpm`. The server returns `{ "received": count }`. A retry with the same sample IDs and values succeeds without creating duplicates. Reusing an ID with different values returns HTTP 409 and rolls back the batch.
- `GET /api/heart-rate/samples` returns the latest 15-minute window or the window starting at optional `fromMs`. The JSON includes `fromMs`, an array of `samples` with `recordedAtMs` and `bpm`, and a `truncated` flag for windows exceeding 3,000 readings.
- `GET /api/heart-rate/samples?format=csv&fromMs=...&untilMs=...` exports readings for a day of up to 26 hours. The start is inclusive and the end is exclusive.

Run `swift test` in this directory to check heart-rate decoding, offline storage, and server address validation.
