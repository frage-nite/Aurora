import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { SkipBack, SkipForward, SlidersHorizontal, X } from "lucide-react";
import { AnimatedPlayIcon } from "./AnimatedPlayIcon";
import bloomCornerBl from "../assets/bloom_corner_bl.png";
import { AudioFeatures, AuroraAppState, UserPreferences } from "../types/aurora";
import { resolveBorderGlowColors } from "../utils/borderColors";
import {
  BorderCursorState,
  BorderParticle,
  BorderRectLike,
  NormalizedImageSample,
  buildCursorDissolveMask,
  extractFlowerSamplesFromImage,
  isCursorNearActiveZone,
  isInBlackDockZone,
  mapFlowerSamplesToCorner,
  sampleRimParticles,
  stepAndDrawDissolveParticles,
} from "../utils/borderDissolve";
import { CornerBloomOverlay } from "./CornerBloomOverlay";
import { RenderErrorBoundary } from "./RenderErrorBoundary";

interface BorderGlowWindowProps {
  appState: AuroraAppState;
  audioFeaturesRef?: React.RefObject<AudioFeatures | null>;
  onControlMedia?: (action: "play_pause" | "next" | "previous") => void;
  onUpdatePrefs?: (patch: Partial<UserPreferences>) => void;
}

function setElementMask(el: HTMLDivElement | null, maskValue: string): void {
  if (!el) return;
  el.style.maskImage = maskValue;
  (el.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = maskValue;
}

export const BorderGlowWindow: React.FC<BorderGlowWindowProps> = ({
  appState,
  audioFeaturesRef,
  onControlMedia,
  onUpdatePrefs,
}) => {
  const { preferences: prefs, palette, audioFeatures, arbitrated } = appState;
  const [dockVisible, setDockVisible] = useState(false);
  const reducedMotion = prefs.pauseAnimations || prefs.reducedMotionOverride;
  const showBorderGlow = prefs.borderEnabled;
  const showBlackBackdrop = prefs.blackBackground;
  const showBloomCorners =
    prefs.lyricStyle === "web" &&
    (prefs.borderEnabled || (prefs.showDesktopLyrics && Boolean(arbitrated.selected)));
  const isCornersOnly = prefs.borderTheme === "corners_only";

  const maskHostRef = useRef<HTMLDivElement | null>(null);
  const borderGlowRef = useRef<HTMLDivElement | null>(null);
  const borderPulseLayerRef = useRef<HTMLDivElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flowerTemplateRef = useRef<NormalizedImageSample[]>([]);
  const flowerRectsRef = useRef<BorderRectLike[]>([]);
  const particlesRef = useRef<BorderParticle[]>([]);
  const cursorRef = useRef<BorderCursorState>({ x: -999, y: -999, active: false });
  const smoothCursorRef = useRef<{ x: number; y: number; initialized: boolean }>({
    x: -999,
    y: -999,
    initialized: false,
  });
  const strengthRef = useRef(0);
  const lastMaskAppliedRef = useRef("none");
  const lastMaskCoordRef = useRef<{ x: number; y: number; s: number }>({
    x: -999,
    y: -999,
    s: -1,
  });
  const particlesWereActiveRef = useRef(false);
  const audioRef = useRef(audioFeatures);
  audioRef.current = audioFeatures;

  // Drive border glow pulse/breathing/music-sync PURELY via GPU opacity on refs (0 React re-renders,
  // 0 full-screen box-shadow blur re-rasterizations that previously froze the cursor dissolve circle on beats).
  useEffect(() => {
    if (
      !showBorderGlow ||
      prefs.borderAnimation === "static" ||
      reducedMotion
    ) {
      if (borderGlowRef.current) {
        borderGlowRef.current.style.opacity = String(prefs.borderIntensity);
      }
      if (borderPulseLayerRef.current) {
        borderPulseLayerRef.current.style.opacity = "0";
      }
      return;
    }

    let raf = 0;
    let disposed = false;
    const start = performance.now();

    const tick = (now: number) => {
      if (disposed) return;
      const phase = (now - start) / 1000;
      const liveAudio = audioFeaturesRef?.current ?? audioRef.current;

      let dynamicIntensity = prefs.borderIntensity;
      let pulseOpacity = 0;

      if (prefs.borderAnimation === "music_sync") {
        const pulse = liveAudio.active
          ? liveAudio.beatPulse * 0.72 + liveAudio.rms * 0.28
          : Math.abs(Math.sin(phase * 2.4)) * 0.18;
        dynamicIntensity = Math.min(1, prefs.borderIntensity * (0.76 + pulse * 0.65));
        pulseOpacity = Math.min(0.95, pulse * prefs.borderIntensity);
      } else if (prefs.borderAnimation === "breathing") {
        const wave = 0.5 + 0.5 * Math.sin(phase * 1.8);
        dynamicIntensity = Math.min(1, prefs.borderIntensity * (0.55 + wave * 0.52));
        pulseOpacity = wave * 0.42 * prefs.borderIntensity;
      } else if (prefs.borderAnimation === "ambient_drift") {
        const wave = 0.5 + 0.5 * Math.sin(phase * 0.65);
        pulseOpacity = wave * 0.28 * prefs.borderIntensity;
      }

      if (borderGlowRef.current) {
        borderGlowRef.current.style.opacity = dynamicIntensity.toFixed(3);
      }
      if (borderPulseLayerRef.current) {
        borderPulseLayerRef.current.style.opacity = pulseOpacity.toFixed(3);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [
    showBorderGlow,
    prefs.borderAnimation,
    prefs.borderIntensity,
    reducedMotion,
    audioFeaturesRef,
  ]);

  const { c1, c2 } = resolveBorderGlowColors(prefs, palette);

  const baseThickness = Math.max(4, prefs.borderThickness || 12);
  const cornerSize = Math.round(180 + baseThickness * 5);

  useEffect(() => {
    if (!showBlackBackdrop) {
      setDockVisible(false);
    }
  }, [showBlackBackdrop]);

  useEffect(() => {
    if (!showBorderGlow && !showBloomCorners && !showBlackBackdrop) {
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let lastTickMs = performance.now();

    const rebuildParticleField = () => {
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const next: BorderParticle[] = [];

      const canvas = particleCanvasRef.current;
      if (canvas) {
        // DPR 1 on full-screen soft glow particles cuts GPU framebuffer RAM by 4x on HiDPI displays
        const targetW = Math.max(1, Math.round(vw));
        const targetH = Math.max(1, Math.round(vh));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }

      if (showBorderGlow) {
        const rimSources = sampleRimParticles(vw, vh, {
          cornersOnly: isCornersOnly,
          cornerSize,
          thickness: baseThickness,
          c1,
          c2,
        });
        for (const s of rimSources) {
          next.push({ ...s, x: s.bx, y: s.by, vx: 0, vy: 0 });
        }
      }

      const rects: BorderRectLike[] = [];
      if (showBloomCorners && maskHostRef.current) {
        const blSlot = maskHostRef.current.querySelector(".bloom-corner-slot.slot-bl");
        const trSlot = maskHostRef.current.querySelector(".bloom-corner-slot.slot-tr");
        const template = flowerTemplateRef.current;
        if (blSlot) {
          const r = blSlot.getBoundingClientRect();
          const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          rects.push(rect);
          if (template.length > 0) {
            for (const s of mapFlowerSamplesToCorner(template, "bl", rect)) {
              next.push({ ...s, x: s.bx, y: s.by, vx: 0, vy: 0 });
            }
          }
        }
        if (trSlot) {
          const r = trSlot.getBoundingClientRect();
          const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          rects.push(rect);
          if (template.length > 0) {
            for (const s of mapFlowerSamplesToCorner(template, "tr", rect)) {
              next.push({ ...s, x: s.bx, y: s.by, vx: 0, vy: 0 });
            }
          }
        }
      }

      flowerRectsRef.current = rects;
      particlesRef.current = next;
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      const dt = Math.min(48, Math.max(4, now - lastTickMs));
      lastTickMs = now;

      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const raw = cursorRef.current;
      const sc = smoothCursorRef.current;

      if (raw.active) {
        if (!sc.initialized) {
          sc.x = raw.x;
          sc.y = raw.y;
          sc.initialized = true;
        } else {
          // Near-instant tracking so the clear-through circle stays glued to the pointer
          const lerp = 1 - Math.exp(-dt / 4.5);
          sc.x += (raw.x - sc.x) * lerp;
          sc.y += (raw.y - sc.y) * lerp;
        }
      } else {
        sc.initialized = false;
      }

      const inZone =
        raw.active &&
        isCursorNearActiveZone(raw.x, raw.y, vw, vh, {
          showBorderGlow,
          cornersOnly: isCornersOnly,
          cornerSize,
          flowerRects: flowerRectsRef.current,
        });

      const targetStrength = inZone ? 1 : 0;
      const fadeRate = inZone ? 14 : 85;
      const alpha = 1 - Math.exp(-dt / fadeRate);
      strengthRef.current += (targetStrength - strengthRef.current) * alpha;
      if (Math.abs(targetStrength - strengthRef.current) < 0.008) {
        strengthRef.current = targetStrength;
      }

      const maskX = sc.initialized ? sc.x : raw.x;
      const maskY = sc.initialized ? sc.y : raw.y;
      const prevMask = lastMaskCoordRef.current;
      if (
        Math.abs(maskX - prevMask.x) > 0.45 ||
        Math.abs(maskY - prevMask.y) > 0.45 ||
        Math.abs(strengthRef.current - prevMask.s) > 0.006
      ) {
        lastMaskCoordRef.current = { x: maskX, y: maskY, s: strengthRef.current };
        const maskVal = buildCursorDissolveMask(maskX, maskY, strengthRef.current);
        if (maskVal !== lastMaskAppliedRef.current) {
          lastMaskAppliedRef.current = maskVal;
          setElementMask(maskHostRef.current, maskVal);
        }
      }

      const canvas = particleCanvasRef.current;
      let canvasCtx: CanvasRenderingContext2D | null = null;
      if (canvas) {
        canvasCtx = canvas.getContext("2d");
        if (canvasCtx) {
          canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
        }
      }

      let particlesMoving = false;
      if (inZone || particlesWereActiveRef.current) {
        particlesMoving = stepAndDrawDissolveParticles(
          canvasCtx,
          particlesRef.current,
          vw,
          vh,
          maskX,
          maskY,
          inZone,
          reducedMotion
        );
        particlesWereActiveRef.current = particlesMoving;
      }

      const cursorStillClosing =
        raw.active &&
        sc.initialized &&
        (Math.abs(raw.x - sc.x) > 0.4 || Math.abs(raw.y - sc.y) > 0.4);

      if (inZone || strengthRef.current > 0.008 || particlesMoving || (inZone && cursorStillClosing)) {
        rafId = requestAnimationFrame(renderFrame);
      } else if (lastMaskAppliedRef.current !== "none") {
        lastMaskAppliedRef.current = "none";
        setElementMask(maskHostRef.current, "none");
      }
    };

    const scheduleFrame = () => {
      if (!rafId && !cancelled) {
        lastTickMs = performance.now();
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const applyIncomingCursor = (nextCursor: BorderCursorState) => {
      cursorRef.current = nextCursor;
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      if (showBlackBackdrop) {
        const hoverDock =
          nextCursor.active && isInBlackDockZone(nextCursor.x, nextCursor.y, vw, vh);
        setDockVisible((prev) => (prev === hoverDock ? prev : hoverDock));
      }
      if (!showBorderGlow && !showBloomCorners) {
        return;
      }
      const near =
        nextCursor.active &&
        isCursorNearActiveZone(nextCursor.x, nextCursor.y, vw, vh, {
          showBorderGlow,
          cornersOnly: isCornersOnly,
          cornerSize,
          flowerRects: flowerRectsRef.current,
        });
      if (near || strengthRef.current > 0.008) {
        scheduleFrame();
      }
    };

    if (showBloomCorners && flowerTemplateRef.current.length === 0) {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        flowerTemplateRef.current = extractFlowerSamplesFromImage(img);
        rebuildParticleField();
      };
      img.src = bloomCornerBl;
      if (img.complete && img.naturalWidth > 0) {
        flowerTemplateRef.current = extractFlowerSamplesFromImage(img);
      }
    }

    const initRaf = requestAnimationFrame(() => {
      if (!cancelled) {
        rebuildParticleField();
      }
    });

    const onResize = () => {
      rebuildParticleField();
      if (strengthRef.current > 0.008) {
        scheduleFrame();
      }
    };
    window.addEventListener("resize", onResize);

    let slotObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && maskHostRef.current) {
      slotObserver = new ResizeObserver(() => {
        rebuildParticleField();
        if (strengthRef.current > 0.008) {
          scheduleFrame();
        }
      });
      slotObserver.observe(maskHostRef.current);
      maskHostRef.current.querySelectorAll(".bloom-corner-slot").forEach((el) => {
        slotObserver?.observe(el);
      });
    }

    let unlistenCursor: (() => void) | null = null;
    let removeBrowserMouse: (() => void) | null = null;
    if ("__TAURI_INTERNALS__" in window) {
      const currentWin = getCurrentWebviewWindow();
      currentWin
        .listen<BorderCursorState>("aurora://border-cursor", (event) => {
          if (!cancelled) {
            applyIncomingCursor(event.payload);
          }
        })
        .then((fn) => {
          if (cancelled) {
            fn();
          } else {
            unlistenCursor = fn;
          }
        })
        .catch(() => {});

      invoke<BorderCursorState>("get_border_cursor")
        .then((initial) => {
          if (!cancelled) {
            applyIncomingCursor(initial);
          }
        })
        .catch(() => {});
    } else {
      const onPointerMove = (ev: MouseEvent) => {
        if (!cancelled) {
          applyIncomingCursor({ x: ev.clientX, y: ev.clientY, active: true });
        }
      };
      const onPointerLeave = () => {
        if (!cancelled) {
          applyIncomingCursor({ x: -999, y: -999, active: false });
        }
      };
      window.addEventListener("mousemove", onPointerMove);
      document.addEventListener("mouseleave", onPointerLeave);
      removeBrowserMouse = () => {
        window.removeEventListener("mousemove", onPointerMove);
        document.removeEventListener("mouseleave", onPointerLeave);
      };
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(initRaf);
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener("resize", onResize);
      if (slotObserver) {
        slotObserver.disconnect();
      }
      if (unlistenCursor) {
        unlistenCursor();
      }
      if (removeBrowserMouse) {
        removeBrowserMouse();
      }
    };
  }, [
    showBorderGlow,
    showBloomCorners,
    showBlackBackdrop,
    isCornersOnly,
    cornerSize,
    baseThickness,
    c1,
    c2,
    reducedMotion,
  ]);

  if (!showBorderGlow && !showBloomCorners && !showBlackBackdrop) {
    return null;
  }

  const baseSpread = Math.round(baseThickness * 1.9);
  const pulseSpread = Math.round(baseThickness * 1.9 + 18);
  const midStop = 50;

  const selectedSession = arbitrated.selected;
  const isPlaying =
    selectedSession?.timeline.status === "Playing" ||
    (selectedSession?.timeline.status === "Buffering" && appState.audioFeatures.active);
  const trackLabel =
    selectedSession?.identity?.title || selectedSession?.playerFamily || "Pitch-Black Stage";

  return (
    <>
      {showBlackBackdrop && <div className="border-pitch-black-backdrop" aria-hidden="true" />}
      <div ref={maskHostRef} className="border-dissolve-mask">
        {showBorderGlow && isCornersOnly && (
          <div
            ref={borderGlowRef}
            className="border-glow-root corners-only"
            aria-hidden="true"
            style={{ opacity: prefs.borderIntensity }}
          >
            <div
              className="corner-arc tl"
              style={{
                width: cornerSize,
                height: cornerSize,
                background: `radial-gradient(circle at 0% 0%, ${c1} 0%, ${c1}66 24%, transparent 68%)`,
                borderTop: `2.5px solid ${c1}`,
                borderLeft: `2.5px solid ${c1}`,
                borderTopLeftRadius: "14px",
              }}
            />
            <div
              className="corner-arc tr"
              style={{
                width: cornerSize,
                height: cornerSize,
                background: `radial-gradient(circle at 100% 0%, ${c2} 0%, ${c2}66 24%, transparent 68%)`,
                borderTop: `2.5px solid ${c2}`,
                borderRight: `2.5px solid ${c2}`,
                borderTopRightRadius: "14px",
              }}
            />
            <div
              className="corner-arc bl"
              style={{
                width: cornerSize,
                height: cornerSize,
                background: `radial-gradient(circle at 0% 100%, ${c2} 0%, ${c2}66 24%, transparent 68%)`,
                borderBottom: `2.5px solid ${c2}`,
                borderLeft: `2.5px solid ${c2}`,
                borderBottomLeftRadius: "14px",
              }}
            />
            <div
              className="corner-arc br"
              style={{
                width: cornerSize,
                height: cornerSize,
                background: `radial-gradient(circle at 100% 100%, ${c1} 0%, ${c1}66 24%, transparent 68%)`,
                borderBottom: `2.5px solid ${c1}`,
                borderRight: `2.5px solid ${c1}`,
                borderBottomRightRadius: "14px",
              }}
            />
          </div>
        )}

        {showBorderGlow && !isCornersOnly && (
          <div
            ref={borderGlowRef}
            className="border-glow-root full-frame"
            aria-hidden="true"
            style={{ opacity: prefs.borderIntensity }}
          >
            {/* Static cached base glow wash — never re-rasterized on audio beats */}
            <div
              className="border-inner-wash"
              style={{
                boxShadow: [
                  `inset 0 0 ${Math.max(8, Math.round(baseSpread * 0.55))}px 2px ${c1}cc`,
                  `inset 0 0 ${Math.max(18, Math.round(baseSpread * 1.45))}px 6px ${c2}88`,
                ].join(", "),
              }}
            />
            {/* Static cached wider bloom wash modulated strictly via GPU opacity on music beats */}
            <div
              ref={borderPulseLayerRef}
              className="border-inner-wash"
              style={{
                opacity: 0,
                boxShadow: [
                  `inset 0 0 ${Math.max(16, Math.round(pulseSpread * 0.72))}px 3px ${c1}`,
                  `inset 0 0 ${Math.max(28, Math.round(pulseSpread * 1.6))}px 8px ${c2}cc`,
                ].join(", "),
              }}
            />
            <svg
              className="border-crisp-rim"
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="auroraRimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={c1} />
                  <stop offset={`${midStop}%`} stopColor={prefs.borderSmoothGradient ? c2 : c1} />
                  <stop offset="100%" stopColor={c2} />
                </linearGradient>
              </defs>
              <rect
                x="1"
                y="1"
                width="998"
                height="998"
                rx="12"
                ry="12"
                fill="none"
                stroke="url(#auroraRimGrad)"
                strokeWidth="5"
              />
              <rect
                x="1"
                y="1"
                width="998"
                height="998"
                rx="12"
                ry="12"
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.4"
                opacity="0.72"
              />
            </svg>
          </div>
        )}

        {showBloomCorners && (
          <RenderErrorBoundary resetKey={`${prefs.lyricStyle}::${prefs.borderEnabled}`}>
            <CornerBloomOverlay
              mode="screen-border"
              reducedMotion={reducedMotion}
              audioFeaturesRef={audioFeaturesRef}
            />
          </RenderErrorBoundary>
        )}
      </div>

      <canvas
        ref={particleCanvasRef}
        className="border-dissolve-particles"
        aria-hidden="true"
      />
      {showBlackBackdrop && (
        <div
          className={`black-screen-dock ${dockVisible ? "is-visible" : ""}`}
          role="toolbar"
          aria-label="Black screen playback controls"
        >
          <span className="black-dock-title" title={trackLabel}>
            {trackLabel}
          </span>
          <div className="black-dock-actions">
            <button
              type="button"
              className="black-dock-btn"
              onClick={() => onControlMedia?.("previous")}
              title="Previous track"
            >
              <SkipBack size={13} />
            </button>
            <button
              type="button"
              className={`black-dock-btn is-primary ${isPlaying ? "is-playing" : "is-paused"}`}
              onClick={() => onControlMedia?.("play_pause")}
              title={isPlaying ? "Pause" : "Play"}
            >
              <AnimatedPlayIcon isPlaying={isPlaying} size={13} />
            </button>
            <button
              type="button"
              className="black-dock-btn"
              onClick={() => onControlMedia?.("next")}
              title="Next track"
            >
              <SkipForward size={13} />
            </button>
            <span className="black-dock-sep" aria-hidden="true" />
            <button
              type="button"
              className="black-dock-btn is-text"
              onClick={() => {
                if ("__TAURI_INTERNALS__" in window) {
                  void invoke("show_main_window");
                }
              }}
              title="Open Aurora Studio"
            >
              <SlidersHorizontal size={12} />
              <span>Studio</span>
            </button>
            <button
              type="button"
              className="black-dock-btn is-text"
              onClick={() => onUpdatePrefs?.({ blackBackground: false })}
              title="Exit pitch-black background"
            >
              <X size={12} />
              <span>Exit</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
