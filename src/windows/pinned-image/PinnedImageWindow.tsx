// 贴图窗口：置顶显示一张 PNG，焦点蓝色描边，图片上的文字可直接选中复制。
// 交互对齐 PixPin：拖动移动（Alt+拖动忽略文字）、滚轮缩放、双击关闭、右键菜单
// （复制图像/保存图像/识别文字/文本可选/窗口阴影/置顶/关闭/销毁）。
import { useCallback, useEffect, useRef, useState } from "react";
import { PhysicalSize } from "@tauri-apps/api/dpi";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  closePinnedImage,
  copyScreenshotText,
  destroyPinnedImage,
  onPinMenuAction,
  openPinMenu,
  pinCopyImage,
  pinMeta,
  revealPinnedImage,
  pinOcrLines,
  pinSaveImage,
  pinnedImageSrc,
  updatePin,
} from "../../features/screenshot/api";
import { drawCrispCanvas, pinDrawSize, pinGlowPixels } from "../../features/screenshot/imageQuality";
import { useTranslation } from "../../i18n";
import { PinHighlightLayer } from "./PinHighlightLayer";
import { PinTextLayer } from "./PinTextLayer";
import { usePinText } from "./usePinText";
import "./PinnedImageWindow.css";
export function PinnedImageWindow() {
  const { screenshot: t, localeTag } = useTranslation();
  // URL 只带 window=pinned-image 一个参数（额外参数会被资产解析丢掉）；
  // 本地图片路径存在 Rust 托管状态里，用命令按自己的 label 取。
  const label = getCurrentWindow().label;
  const [src, setSrc] = useState<string | null>(null);
  const [cardText, setCardText] = useState<string | null>(null);
  const [opacity, setOpacity] = useState(1);
  const [highlightMode, setHighlightMode] = useState(false);
  const [focused, setFocused] = useState(true);
  const [scale, setScale] = useState(1);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [stageBox, setStageBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null);
  const [textVisible, setTextVisible] = useState(true);
  const [shadowOn, setShadowOn] = useState(false);
  const [topmost, setTopmost] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const basePhysical = useRef<{ width: number; height: number } | null>(null);
  const windowPhysical = useRef<{ width: number; height: number; dpr: number } | null>(null);
  // 拖动改「位移阈值」模式：按下不立刻拖，移动超过 4px 才交给原生拖动，
  // 否则第一次按下就进入系统拖拽循环，Windows 会吞掉后续 dblclick（双击关闭失效的根因）。
  const drag = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const win = useRef(getCurrentWindow());
  const toastTimer = useRef<number | null>(null);
  const pinText = usePinText(label, Boolean(src) && cardText === null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1600);
  }, []);
  useEffect(() => {
    let alive = true;
    void pinMeta(label).then((meta) => {
      if (!alive) return;
      setOpacity(meta.opacity);
      setShadowOn(meta.shadow);
      setTopmost(meta.topmost);
      if (meta.text !== null) setCardText(meta.text);
    }).catch(() => {});
    pinnedImageSrc(label)
      .then((path) => { if (alive) setSrc(path); })
      .catch(() => {});
    return () => { alive = false; };
  }, [label]);
  /** 图片真正加载完成 + 合成一帧后才显示：避免空白窗口闪一下、位置抖一下。 */
  const revealed = useRef(false);
  const reveal = useCallback(() => {
    if (revealed.current) return;
    revealed.current = true;
    setFocused(true);
    // 双帧等待图片被 WebView 合成，再由 Rust 锁定位置后显示：不闪、不挪位。
    requestAnimationFrame(() => requestAnimationFrame(() => {
      void revealPinnedImage(label).catch(() => { void win.current.show(); });
    }));
  }, [label]);
  const close = useCallback(() => { void closePinnedImage(label).catch(() => { void win.current.close(); }); }, [label]);
  /** 销毁：关闭之外还要删掉临时图片文件。 */
  const destroy = useCallback(() => {
    void destroyPinnedImage(label).catch(() => { void win.current.close(); });
  }, [label]);
  // 图片加载失败/太慢也不能让窗口一直藏着：1.5s 兜底显示。
  useEffect(() => {
    const timer = window.setTimeout(reveal, 1500);
    return () => window.clearTimeout(timer);
  }, [reveal]);
  /** 按真实物理像素把贴图画进画布，1:1 时零插值，缩放时分步高质量重采样。 */
  const paintImage = useCallback(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!image || !canvas || !image.naturalWidth || !image.naturalHeight) return;
    const dpr = windowPhysical.current?.dpr || window.devicePixelRatio || 1;
    const winW = windowPhysical.current?.width || Math.round(window.innerWidth * dpr);
    const winH = windowPhysical.current?.height || Math.round(window.innerHeight * dpr);
    const fit = pinDrawSize(image.naturalWidth, image.naturalHeight, winW, winH, dpr);
    drawCrispCanvas(canvas, image, fit.width, fit.height);
    const stageLeft = Math.round((winW - fit.width) / 2);
    const stageTop = Math.round((winH - fit.height) / 2);
    setStageBox({ left: stageLeft / dpr, top: stageTop / dpr, width: fit.width / dpr, height: fit.height / dpr });
  }, []);
  // 文字卡片：内容来自持久索引，不需要图片与 OCR；显示后立即 reveal。
  useEffect(() => { if (cardText !== null) reveal(); }, [cardText, reveal]);

  // 本地 OCR：直接让 Rust 读临时文件识别（不依赖 WebView 图片加载），叠一层
  // 透明文字，鼠标可直接选中复制。图片解码后直接绘制到物理像素画布。
  useEffect(() => {
    if (!src) return;
    let alive = true;
    const image = new Image();
    image.onload = () => {
      if (!alive) return;
      imageRef.current = image;
      setNatural({ width: image.naturalWidth, height: image.naturalHeight });
      void Promise.all([win.current.innerSize(), win.current.scaleFactor()])
        .then(([size, factor]) => {
          if (!alive) return;
          const dpr = Math.max(1, factor || window.devicePixelRatio || 1);
          windowPhysical.current = { width: size.width, height: size.height, dpr };
          const glow = pinGlowPixels(dpr);
          const stageW = Math.max(1, size.width - glow * 2);
          const stageH = Math.max(1, size.height - glow * 2);
          basePhysical.current = Math.abs(stageW - image.naturalWidth) <= 1 && Math.abs(stageH - image.naturalHeight) <= 1
            ? { width: image.naturalWidth, height: image.naturalHeight }
            : { width: stageW, height: stageH };
          paintImage();
          reveal();
        })
        .catch(() => {
          if (!alive) return;
          paintImage();
          reveal();
        });
    };
    image.onerror = () => { if (alive) reveal(); };
    image.src = convertFileSrc(src);
    return () => { alive = false; };
  }, [src, label, paintImage, reveal]);

  const copyImage = useCallback(() => {
    void pinCopyImage(label)
      .then(() => showToast(t.copied))
      .catch((error) => showToast(`${t.copyFailed}：${String(error)}`));
  }, [label, showToast, t]);

  const saveImage = useCallback(() => {
    void (async () => {
      const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
      const name = `FlyIsland-${stamp}.png`;
      // 记住的保存位置作为起点；没有记住时仍交给系统（通常是上次的文件夹）。
      const path = await saveDialog({
        title: t.saveTitle,
        defaultPath: name,
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (!path) return;
      await pinSaveImage(label, path);
      showToast(t.pinSaved);
    })().catch((error) => showToast(`${t.pinSaveFailed}：${String(error)}`));
  }, [label, showToast, t]);

  /** 识别并复制全部文字：已有识别结果就直接复制，没有再跑一次；结果反馈到 toast。 */
  const copyText = useCallback(() => {
    const write = (text: string) => {
      if (!text.trim()) { showToast(t.nothingFound); return; }
      void copyScreenshotText(text)
        .then(() => showToast(t.copied))
        .catch((error) => showToast(`${t.copyFailed}：${String(error)}`));
    };
    if (cardText !== null) { write(cardText); return; }
    const cached = pinText.plainText();
    if (cached.trim()) { write(cached); return; }
    void pinOcrLines(label)
      .then((result) => write(result.map((line) => line.text).join("\n")))
      .catch(() => showToast(t.nothingFound));
  }, [cardText, label, pinText, showToast, t]);

  const toggleShadow = useCallback(() => {
    setShadowOn((value) => {
      const next = !value;
      void win.current.setShadow(next).catch(() => {});
      void updatePin(label, { shadow: next }).catch(() => {});
      return next;
    });
  }, [label]);
  const toggleTopmost = useCallback(() => {
    setTopmost((value) => {
      const next = !value;
      void win.current.setAlwaysOnTop(next).catch(() => {});
      void updatePin(label, { topmost: next }).catch(() => {});
      return next;
    });
  }, [label]);
  const adjustOpacity = useCallback((delta: number) => {
    setOpacity((value) => {
      const next = Math.round(Math.min(1, Math.max(0.3, value + delta)) * 10) / 10;
      showToast(t.pinOpacity(Math.round(next * 100)));
      void updatePin(label, { opacity: next }).catch(() => {});
      return next;
    });
  }, [label, showToast, t]);
  const toggleHighlight = useCallback(() => {
    setHighlightMode((value) => { showToast(t.pinHighlight); return !value; });
  }, [showToast, t]);
  const toggleText = useCallback(() => {
    setTextVisible((value) => !value);
  }, []);

  /** Ctrl+C：有选中文字就复制文字，没选中才复制整张图（PixPin 同款）。 */
  const copySelectionOrImage = useCallback(() => {
    const selected = window.getSelection()?.toString().trim() ?? "";
    if (!selected) {
      if (cardText !== null) {
        void copyScreenshotText(cardText).then(() => showToast(t.copied)).catch((error) => showToast(`${t.copyFailed}：${String(error)}`));
      } else copyImage();
      return;
    }
    void copyScreenshotText(selected)
      .then(() => showToast(t.copied))
      .catch((error) => showToast(`${t.copyFailed}：${String(error)}`));
  }, [cardText, copyImage, showToast, t]);

  useEffect(() => {
    let alive = true;
    const syncWindowSize = () => {
      void Promise.all([win.current.innerSize(), win.current.scaleFactor()]).then(([size, factor]) => {
        if (!alive) return;
        const dpr = Math.max(1, factor || window.devicePixelRatio || 1);
        windowPhysical.current = { width: size.width, height: size.height, dpr };
        if (!basePhysical.current) {
          const glow = pinGlowPixels(dpr);
          basePhysical.current = { width: Math.max(1, size.width - glow * 2), height: Math.max(1, size.height - glow * 2) };
        }
        paintImage();
      }).catch(() => {});
    };
    syncWindowSize();
    window.addEventListener("resize", syncWindowSize);
    return () => {
      alive = false;
      window.removeEventListener("resize", syncWindowSize);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, [paintImage]);

  // 系统原生右键菜单的动作回传（Rust emit "pin-menu-action"）。
  useEffect(() => {
    let disposed = false;
    let off: (() => void) | undefined;
    const actions: Record<string, () => void> = {
      text: toggleText, recognize: copyText, copy: copyImage, "copy-text": copyText, save: saveImage,
      highlight: toggleHighlight, "opacity-down": () => adjustOpacity(-0.1), "opacity-up": () => adjustOpacity(0.1),
      shadow: toggleShadow, topmost: toggleTopmost, close, destroy,
    };
    void onPinMenuAction((action) => {
      actions[action]?.();
    }).then((unsubscribe) => {
      if (disposed) unsubscribe();
      else off = unsubscribe;
    }).catch(() => {});
    return () => { disposed = true; off?.(); };
  }, [toggleText, copyText, copyImage, saveImage, toggleShadow, toggleTopmost, toggleHighlight, adjustOpacity, close, destroy]);

  useEffect(() => {
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.key === "Escape" && event.shiftKey) { event.preventDefault(); destroy(); }
      else if (event.key === "Escape") { event.preventDefault(); close(); }
      else if ((event.ctrlKey || event.metaKey) && key === "c") { event.preventDefault(); copySelectionOrImage(); }
      else if ((event.ctrlKey || event.metaKey) && key === "s") { event.preventDefault(); saveImage(); }
      else if (event.shiftKey && key === "c") { event.preventDefault(); copyText(); } else if ((event.ctrlKey || event.metaKey) && key === "a") {
        event.preventDefault();
        const selection = window.getSelection();
        const node = document.querySelector(".pin-text-layer");
        if (selection && node) {
          const range = document.createRange();
          range.selectNodeContents(node);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        // 单键快捷键对齐 PixPin：E 文本可选 / Y 阴影 / T 置顶 / H 划重点 / [ ] 透明度。
        if (key === "e") { event.preventDefault(); toggleText(); }
        else if (key === "y") { event.preventDefault(); toggleShadow(); }
        else if (key === "t") { event.preventDefault(); toggleTopmost(); }
        else if (key === "h") { event.preventDefault(); toggleHighlight(); }
        else if (key === "[") { event.preventDefault(); adjustOpacity(-0.1); }
        else if (key === "]") { event.preventDefault(); adjustOpacity(0.1); }
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey);
    };
  }, [close, copySelectionOrImage, copyText, destroy, saveImage, toggleShadow, toggleText, toggleTopmost, toggleHighlight, adjustOpacity]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    // 菜单内部点击必须放行：pointerdown 先冒泡到这里就把菜单卸载的话，
    // 菜单项的 click 永远不会触发（右键菜单所有功能「点了没反应」的根因）。
    if ((event.target as HTMLElement).closest(".pin-ctx-menu, .pin-text-menu")) return;
    setMenu(null);
    // 落在图片空白处（或 Alt+按下）才进入候选拖动；落在文字上则让文字可选中。
    if (event.altKey || !(event.target as HTMLElement).closest(".pin-text-line, .pin-text-card, .pin-highlight-layer, .pin-char-menu")) {
      drag.current = { x: event.clientX, y: event.clientY, dragging: false };
    }
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const state = drag.current;
    if (!state || state.dragging) return;
    if (Math.hypot(event.clientX - state.x, event.clientY - state.y) < 4) return;
    state.dragging = true;
    void win.current.startDragging();
  };
  const onPointerUp = () => { drag.current = null; };

  const onWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    const base = basePhysical.current;
    if (!base) return;
    const dpr = windowPhysical.current?.dpr || window.devicePixelRatio || 1;
    const glow = pinGlowPixels(dpr);
    const next = Math.max(0.3, Math.min(4, Math.round((scale + (event.deltaY < 0 ? 0.1 : -0.1)) * 10) / 10));
    const targetImgW = next === 1 ? base.width : Math.max(1, Math.round(base.width * next));
    const targetImgH = next === 1 ? base.height : Math.max(1, Math.round(base.height * next));
    const nextWinW = targetImgW + glow * 2;
    const nextWinH = targetImgH + glow * 2;
    void win.current.setSize(new PhysicalSize(nextWinW, nextWinH))
      .then(() => {
        windowPhysical.current = { width: nextWinW, height: nextWinH, dpr };
        setScale(next);
        paintImage();
      })
      .catch((cause) => showToast(String(cause)));
  };

  const onDoubleClick = (event: React.MouseEvent) => {
    // 双击文字是选词，不关闭贴图；双击图片空白处才关闭。
    if ((event.target as HTMLElement).closest(".pin-text-line, .pin-text-card")) return;
    close();
  };
  const onMouseUp = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (text) setMenu({ x: event.clientX, y: event.clientY, text });
    else setMenu(null);
  };
  const onContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    setMenu(null);
    // 系统原生菜单在窗口外弹出，小图也不会被裁；坐标要用屏幕物理像素。
    void openPinMenu(label, event.screenX, event.screenY, textVisible, shadowOn, topmost, localeTag.startsWith("en")).catch(() => {});
  };

  return (
    <div className={`pin-root${focused ? " pin-root-focused" : ""}`} style={{ opacity }} onPointerDown={onPointerDown}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel}
      onDoubleClick={onDoubleClick} onMouseUp={onMouseUp} onContextMenu={onContextMenu}>
      <div className="pin-stage" style={stageBox ? { left: stageBox.left, top: stageBox.top, width: stageBox.width, height: stageBox.height, right: "auto", bottom: "auto" } : undefined}>
        {cardText !== null ? <div className="pin-text-card">{cardText}</div> : <>
          <canvas ref={canvasRef} className="pin-image" aria-label={t.pin} />
          <PinTextLayer lines={pinText.lines} natural={natural} visible={textVisible} onReplace={pinText.replaceChar} />
          <PinHighlightLayer label={label} active={highlightMode} width={stageBox?.width ?? 0} height={stageBox?.height ?? 0}
            imageRef={imageRef} onError={showToast} />
        </>}
      </div>
      {menu ? (
        <div className="pin-text-menu" style={{ left: Math.max(0, Math.min(menu.x, window.innerWidth - 90)), top: Math.max(0, Math.min(menu.y, window.innerHeight - 36)) }}
          onClick={() => {
            void copyScreenshotText(menu.text)
              .then(() => showToast(t.copied))
              .catch(() => showToast(t.copyFailed));
            setMenu(null);
          }}>
          {t.copy}
        </div>
      ) : null}
      {toast ? <div className="pin-toast">{toast}</div> : null}
    </div>
  );
}
