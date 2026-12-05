export const RECORDING_WINDOW_MS = 15 * 60 * 1000;
export const MINUTE_MS = 60_000;
export const MIN_RECORDED_SECONDS = 45;

export type RecordedReading = {
  recordedAtMs: number;
  bpm: number;
};

export type RecordingWindow = {
  fromMs: number | null;
  samples: RecordedReading[];
  truncated: boolean;
};

export type RecordingMinute = {
  startMs: number;
  averageBpm: number;
  recordedSeconds: number;
};

export type RecordingDay = { minutes: RecordingMinute[] };
