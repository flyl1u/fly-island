// 截图回归页共用：模拟原生冻结一帧（screenshot-arm 事件 + screenshot_frame 命令）。
import { emit } from "@tauri-apps/api/event";
import type { ArmPayload } from "../../src/features/screenshot/api";

type FrameSpec = {
  x?: number;
  y?: number;
  width: number;
  height: number;
  scale?: number;
  recording?: boolean;
  cursor?: [number, number];
  windows?: ArmPayload["windows"];
  /** 填充 RGBA 像素；默认整屏 220 灰。 */
  paint?: (rgba: Uint8Array, width: number, height: number) => void;
};

let nextId = 1;
let pending: { id: number; buffer: ArrayBuffer } | null = null;
export let framesTaken = 0;

/** 准备一帧并返回它的事件载荷（冷启动页面由 screenshot_ready 取走）。 */
export function prepareFrame(spec: FrameSpec): ArmPayload {
  const id = nextId++;
  const buffer = new ArrayBuffer(8 + spec.width * spec.height * 4);
  new DataView(buffer).setUint32(0, spec.width, true);
  new DataView(buffer).setUint32(4, spec.height, true);
  const rgba = new Uint8Array(buffer, 8);
  if (spec.paint) spec.paint(rgba, spec.width, spec.height); else rgba.fill(220);
  pending = { id, buffer };
  const x = spec.x ?? 0, y = spec.y ?? 0;
  return { id, recording: spec.recording, x, y, width: spec.width, height: spec.height, scale: spec.scale ?? window.devicePixelRatio,
    cursor: spec.cursor ?? [x + 1, y + 1], windows: spec.windows ?? [] };
}

/** 模拟一次快捷键：准备一帧并发出 screenshot-arm。 */
export async function armScreenshot(spec: FrameSpec): Promise<ArmPayload> {
  const payload = prepareFrame(spec);
  await emit("screenshot-arm", payload);
  return payload;
}

/** mockIPC 里处理 screenshot_frame：每帧只能取一次，和原生一致。 */
export function takeFrame(payload: unknown): ArrayBuffer {
  const id = Number((payload as { id?: unknown } | undefined)?.id);
  if (!pending || pending.id !== id) throw new Error(`frame ${id} unavailable`);
  const { buffer } = pending;
  pending = null;
  framesTaken++;
  return buffer;
}
