export const RECORDING_WINDOW_MS = 15 * 60 * 1000;

export type RecordedReading = {
  recordedAtMs: number;
  bpm: number;
};

export type RecordingWindow = {
  fromMs: number | null;
  samples: RecordedReading[];
  truncated: boolean;
};
