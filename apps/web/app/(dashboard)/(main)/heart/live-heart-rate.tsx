"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Bluetooth } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
import {
  getHeartRateBluetooth,
  getHeartRateDeviceOptions,
  HEART_RATE_MEASUREMENT,
  HEART_RATE_SERVICE,
  readHeartRate,
  type HeartRateCharacteristic,
} from "./heart-rate-bluetooth";

const SIGNAL_TIMEOUT_MS = 10_000;
const HISTORY_MS = 60_000;
type Sample = { rate: number; at: number };
type Attempt = { dispose: () => void };

function subscribeToBrowserSupport() {
  return () => {};
}

export function LiveHeartRate() {
  const heading = useId();
  const supported = useSyncExternalStore(
    subscribeToBrowserSupport,
    () => Boolean(getHeartRateBluetooth()),
    () => false,
  );
  const [state, setState] = useState<"idle" | "pairing" | "connected">("idle");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [message, setMessage] = useState("");
  const active = useRef<Attempt | null>(null);

  useEffect(() => () => {
    const attempt = active.current;
    active.current = null;
    attempt?.dispose();
  }, []);

  function disconnect(message = "") {
    const attempt = active.current;
    active.current = null;
    attempt?.dispose();
    setState("idle");
    setSamples([]);
    setMessage(message);
  }

  async function connect(scanAll = false) {
    const bluetooth = getHeartRateBluetooth();
    if (!bluetooth || active.current) return;

    const attempt: Attempt = { dispose: () => {} };
    active.current = attempt;
    setState("pairing");
    setMessage("");

    let selectedDevice = false;
    try {
      const device = await bluetooth.requestDevice(getHeartRateDeviceOptions(scanAll));
      if (active.current !== attempt) return;
      selectedDevice = true;
      const gatt = device.gatt;
      if (!gatt) throw new Error("Missing GATT connection");

      let characteristic: HeartRateCharacteristic | undefined;
      let signalTimer: number | undefined;
      const onDisconnect = () => {
        if (active.current === attempt) disconnect("Bluetooth disconnected. Pair again to resume.");
      };
      const onMeasurement = () => {
        if (active.current !== attempt) return;
        const rate = readHeartRate(characteristic?.value);
        if (rate == null) return;

        const at = Date.now();
        setMessage("");
        setSamples((previous) => [...previous.filter((sample) => sample.at > at - HISTORY_MS).slice(-119), { rate, at }]);
        window.clearTimeout(signalTimer);
        signalTimer = window.setTimeout(() => {
          if (active.current !== attempt) return;
          setSamples([]);
          setMessage("Waiting for a fresh Bluetooth reading.");
        }, SIGNAL_TIMEOUT_MS);
      };
      attempt.dispose = () => {
        window.clearTimeout(signalTimer);
        characteristic?.removeEventListener("characteristicvaluechanged", onMeasurement);
        device.removeEventListener("gattserverdisconnected", onDisconnect);
        gatt.disconnect();
      };

      device.addEventListener("gattserverdisconnected", onDisconnect);
      const server = await gatt.connect();
      if (active.current !== attempt) {
        server.disconnect();
        return;
      }
      const service = await server.getPrimaryService(HEART_RATE_SERVICE);
      const measurement = await service.getCharacteristic(HEART_RATE_MEASUREMENT);
      if (active.current !== attempt) return;

      characteristic = measurement;
      measurement.addEventListener("characteristicvaluechanged", onMeasurement);
      await measurement.startNotifications();
      if (active.current === attempt) setState("connected");
    } catch (error) {
      if (active.current !== attempt) return;
      const errorName = error instanceof DOMException ? error.name : undefined;
      if (errorName === "NotFoundError" && selectedDevice) {
        disconnect("The selected device’s heart-rate service is unavailable. Check Heart Rate Broadcast and try again.");
      } else if (errorName === "NotFoundError") {
        const available = await bluetooth.getAvailability?.().catch(() => undefined);
        if (active.current !== attempt) return;
        if (available === false) {
          disconnect("Bluetooth is unavailable. Turn on Bluetooth and check browser permissions. In Brave, enable Web Bluetooth API in brave://flags and relaunch.");
          return;
        }
        disconnect(scanAll
          ? "No device selected. Check that Bluetooth is on and Heart Rate Broadcast is enabled."
          : "No device selected. If your band is missing, try Scan all devices.");
      } else if (errorName === "NotAllowedError" || errorName === "SecurityError") {
        disconnect("Check Bluetooth permissions in your browser and device settings, then try again.");
      } else {
        disconnect("Couldn’t connect. Check Heart Rate Broadcast and try again.");
      }
    }
  }

  const latest = samples.at(-1);
  const status = message || (state === "connected" && !latest ? "Waiting for a heart rate reading." : "");

  return (
    <section aria-labelledby={heading} className="card mt-6">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <div>
          <h2 id={heading} className="text-sm font-semibold text-neutral-900">Live heart rate</h2>
          <p className="mt-0.5 text-xs text-neutral-600">
            {supported
              ? "Enable Heart Rate Broadcast in WHOOP, then pair your band nearby."
              : "Pairing needs a Web Bluetooth browser, such as Chrome on a supported device, over HTTPS or localhost."}
          </p>
        </div>
        {supported && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => state === "connected" ? disconnect() : void connect()}
              disabled={state === "pairing"}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:opacity-50"
            >
              <Bluetooth className="size-3.5" aria-hidden="true" />
              {state === "connected" ? "Disconnect Bluetooth" : state === "pairing" ? "Pairing…" : "Pair Bluetooth"}
            </button>
            {state !== "connected" && (
              <button
                type="button"
                onClick={() => void connect(true)}
                disabled={state === "pairing"}
                className="min-h-9 rounded-md px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:opacity-50"
              >
                Scan all devices
              </button>
            )}
          </div>
        )}
      </header>
      {status && <p role="status" className="border-t px-4 py-2 text-xs text-neutral-600 sm:px-5">{status}</p>}
      {state === "connected" && (
        <div className="grid items-center gap-4 border-t bg-[#101c2a] px-4 py-4 text-slate-100 sm:grid-cols-[auto_minmax(0,1fr)] sm:px-5">
          <div>
            <p className="font-mono text-xs text-slate-300">Bluetooth reading</p>
            <p className="mt-1 text-4xl leading-none tabular-nums">
              {latest?.rate ?? "—"} <span className="font-mono text-sm text-slate-300">bpm</span>
            </p>
          </div>
          <div aria-hidden="true" className="min-w-0">
            {samples.length > 1 && (
              <ResponsiveContainer width="100%" height={68} minWidth={0}>
                <LineChart data={samples}>
                  <XAxis dataKey="at" type="number" domain={["dataMin", "dataMax"]} hide />
                  <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
                  <Line dataKey="rate" stroke="#7dd3fc" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
          <p className="text-xs text-slate-300 sm:col-span-2">Live readings stay in this tab.</p>
        </div>
      )}
    </section>
  );
}
