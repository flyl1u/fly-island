import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type RecordingCodec = "h264" | "h265";
export type RecordingAudio = "silent" | "system" | "microphone" | "both";
export type RecordingOptions = {
  rect: number[]; fps: 15 | 30 | 60; codec: RecordingCodec; audio: RecordingAudio;
  microphoneId: string | null; cursor: boolean; highlight: boolean;
  maxMinutes: number | null;
  quality: "original" | "high" | "standard";
};
export type RecordingStatus = {
  id: number; phase: "recording" | "paused" | "saving" | "done" | "error";
  elapsedMs: number; systemPeak: number; microphonePeak: number;
  frames: number; dropped: number; draft?: boolean; reason?: string;
};
export type RecordingDevices = { hevc: boolean; microphones: { id: string; name: string }[]; folder: string };

export const configureScreenshotRecording = (enabled: boolean, shortcut: string) =>
  invoke<string>("configure_screenshot_recording", { enabled, shortcut });
export const recordingDevices = () => invoke<RecordingDevices>("screenshot_recording_devices");
export const clipRecordingPanel = (id: number, panel: number[] | null, hideIsland = false) =>
  invoke<void>("screenshot_recording_clip", { id, panel, hideIsland });
export const resizeRecordingPanel = (id: number, size: [number, number]) =>
  invoke<void>("screenshot_recording_panel_size", { id, size });
export const startRecording = (id: number, options: RecordingOptions) =>
  invoke<void>("screenshot_recording_start", { id, options });
export const controlRecording = (id: number, action: "pause" | "resume" | "stop") =>
  invoke<void>("screenshot_recording_control", { id, action });
export const onRecordingStatus = (handler: (status: RecordingStatus) => void) =>
  listen<RecordingStatus>("screenshot-recording-status", ({ payload }) => handler(payload));
/** Mirrors `CopyResult` in `src-tauri/src/screenshot/recording/export.rs`. */
export type RecordingCopyResult = { path: string; shelved: boolean };

export const openRecordingPreview = (id: number) =>
  invoke<{ path: string; suggestedName: string }>("screenshot_recording_preview", { id });
export type AnimationOptions = { width: number; fps: number; format?: "gif" | "apng" };
export const exportRecording = (id: number, fromMs: number, toMs: number, gif: AnimationOptions | null, target: string) =>
  invoke<string>("screenshot_recording_export", { id, fromMs, toMs, gif, target });
export const copyRecording = (id: number, fromMs: number, toMs: number, gif: AnimationOptions | null, addToShelf: boolean) =>
  invoke<RecordingCopyResult>("screenshot_recording_copy", { id, fromMs, toMs, gif, addToShelf });
