export const HEART_RATE_SERVICE = "heart_rate";
export const HEART_RATE_MEASUREMENT = "heart_rate_measurement";

type Service = {
  getCharacteristic(name: typeof HEART_RATE_MEASUREMENT): Promise<HeartRateCharacteristic>;
};
type Gatt = {
  connect(): Promise<Gatt>;
  disconnect(): void;
  getPrimaryService(name: typeof HEART_RATE_SERVICE): Promise<Service>;
};
type Monitor = EventTarget & { gatt?: Gatt };
export type HeartRateCharacteristic = EventTarget & {
  readonly value?: DataView;
  startNotifications(): Promise<unknown>;
};
type HeartRateService = typeof HEART_RATE_SERVICE;
type DeviceFilter = { services: HeartRateService[] } | { namePrefix: string };
type DeviceOptions = { optionalServices: HeartRateService[] } & (
  { filters: DeviceFilter[] } | { acceptAllDevices: true }
);
type Bluetooth = {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: DeviceOptions): Promise<Monitor>;
};

export function getHeartRateBluetooth() {
  if (!window.isSecureContext) return undefined;
  return (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
}

export function getHeartRateDeviceOptions(scanAll: boolean): DeviceOptions {
  const services: HeartRateService[] = [HEART_RATE_SERVICE];
  if (scanAll) return { acceptAllDevices: true, optionalServices: services };

  return {
    filters: [
      { services },
      { namePrefix: "WHOOP" },
      { namePrefix: "Whoop" },
      { namePrefix: "whoop" },
    ],
    optionalServices: services,
  };
}

export function readHeartRate(value?: DataView): number | null {
  if (!value || value.byteLength < 2) return null;

  const flags = value.getUint8(0);
  const contactSupported = (flags & 0x04) !== 0;
  const contactDetected = (flags & 0x02) !== 0;
  if (contactSupported && !contactDetected) return null;

  const sixteenBit = (flags & 0x01) !== 0;
  if (sixteenBit && value.byteLength < 3) return null;
  const rate = sixteenBit ? value.getUint16(1, true) : value.getUint8(1);
  return rate > 0 ? rate : null;
}
