"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { parseYouTubeId } from "@/lib/coding-drill";
import { loadYouTubeApi } from "@/components/drill-video";
import { clampToClip, endOfClipAction, hasReachedClipEnd } from "@/lib/video-clip";

type Props = {
  url: string;
  /** called once when the video plays through to the end */
  onEnded?: () => void;
  /**
   * When false the video is a normal, freely seekable player (e.g. admin
   * preview, or a learner who has already watched it all the way through).
   * Defaults to true.
   */
  restricted?: boolean;
  /** optional clip window in seconds; null/undefined = whole video */
  start?: number | null;
  end?: number | null;
  className?: string;
};

// How far past the furthest watched point playback may drift before we treat
// it as a skip (covers normal playback and buffering jitter).
const SKIP_TOLERANCE = 1.5;

/**
 * Learner video player that stops viewers skipping ahead: any attempt to jump
 * past the furthest point they have actually played is reverted, playback
 * speed is locked to 1x, and `onEnded` fires only when the video finishes.
 * Rewinding is allowed. Works for direct files and YouTube links.
 *
 * Note: this is enforced in the browser, so it deters casual skipping but
 * can't stop a determined user tampering with their own browser.
 */
export function RestrictedVideo({
  url,
  onEnded,
  restricted = true,
  start = null,
  end = null,
  className,
}: Props) {
  const tr = useTranslations("video");
  const ytId = parseYouTubeId(url);
  const [finished, setFinished] = useState(false);

  // Keep the latest callback without re-running the player effects.
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const handleEnded = useCallback(() => {
    setFinished(true);
    onEndedRef.current?.();
  }, []);

  return (
    <div className={className}>
      <div className="aspect-video overflow-hidden rounded-xl bg-slate-900">
        {ytId ? (
          <YouTubeRestricted
            ytId={ytId}
            restricted={restricted}
            start={start}
            end={end}
            onEnded={handleEnded}
          />
        ) : (
          <NativeRestricted
            url={url}
            restricted={restricted}
            start={start}
            end={end}
            onEnded={handleEnded}
          />
        )}
      </div>

      {restricted && (
        <p
          className={`mt-2 flex items-center gap-1.5 text-xs ${
            finished ? "text-green-600" : "text-slate-500"
          }`}
        >
          {finished ? (
            <>
              <CheckCircle2 size={13} />
              {tr("watched")}
            </>
          ) : (
            <>
              <Lock size={13} />
              {tr("watchAll")}
            </>
          )}
        </p>
      )}
    </div>
  );
}

function NativeRestricted({
  url,
  restricted,
  start,
  end,
  onEnded,
}: {
  url: string;
  restricted: boolean;
  start: number | null;
  end: number | null;
  onEnded: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Furthest point legitimately reached (seconds).
  const maxRef = useRef(start ?? 0);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let endFired = false;
    const hasClip = start !== null || end !== null;

    const onLoaded = () => {
      if (start !== null && v.currentTime < start) v.currentTime = start;
    };
    if (v.readyState >= 1) onLoaded();

    const onTimeUpdate = () => {
      if (hasClip && hasReachedClipEnd(v.currentTime, end)) {
        if (!v.paused) v.pause();
        if (!endFired) {
          endFired = true;
          onEnded();
        }
        return;
      }
      if (!restricted) return;
      if (!v.seeking && v.currentTime - maxRef.current <= SKIP_TOLERANCE) {
        maxRef.current = Math.max(maxRef.current, v.currentTime);
      }
    };
    const onSeeking = () => {
      if (hasClip) {
        const back = clampToClip(v.currentTime, {
          start,
          end,
          restricted,
          max: maxRef.current,
          tolerance: 0.25,
        });
        if (back !== null) v.currentTime = back;
        return;
      }
      if (restricted && v.currentTime > maxRef.current + 0.25) {
        v.currentTime = maxRef.current;
      }
    };
    const onPlayEv = () => {
      // Replaying after the clip finished starts from the clip start again.
      if (hasClip && hasReachedClipEnd(v.currentTime, end)) {
        v.currentTime = start ?? 0;
        endFired = false;
      }
    };
    const onRate = () => {
      if (restricted && v.playbackRate !== 1) v.playbackRate = 1;
    };
    const ended = () => onEnded();

    v.addEventListener("loadedmetadata", onLoaded);
    v.addEventListener("play", onPlayEv);
    v.addEventListener("timeupdate", onTimeUpdate);
    v.addEventListener("seeking", onSeeking);
    v.addEventListener("ratechange", onRate);
    v.addEventListener("ended", ended);
    return () => {
      v.removeEventListener("loadedmetadata", onLoaded);
      v.removeEventListener("play", onPlayEv);
      v.removeEventListener("timeupdate", onTimeUpdate);
      v.removeEventListener("seeking", onSeeking);
      v.removeEventListener("ratechange", onRate);
      v.removeEventListener("ended", ended);
    };
  }, [restricted, onEnded, start, end]);

  return (
    <video
      ref={videoRef}
      src={url}
      controls
      controlsList={restricted ? "nodownload noplaybackrate" : undefined}
      disablePictureInPicture={restricted}
      onContextMenu={restricted ? (e) => e.preventDefault() : undefined}
      className="h-full w-full object-contain"
    />
  );
}

function YouTubeRestricted({
  ytId,
  restricted,
  start,
  end,
  onEnded,
}: {
  ytId: string;
  restricted: boolean;
  start: number | null;
  end: number | null;
  onEnded: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const restrictedRef = useRef(restricted);
  useEffect(() => {
    restrictedRef.current = restricted;
  }, [restricted]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let player: any = null;
    let max = start ?? 0;
    let endFired = false;
    let atEnd = false;
    const mediaId = `yt-${ytId}-${Math.random().toString(36).slice(2)}`;

    loadYouTubeApi().then(() => {
      if (cancelled || !containerRef.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const YT = (window as any).YT;
      if (!YT?.Player) return;

      containerRef.current.innerHTML = "";
      const host = document.createElement("div");
      containerRef.current.appendChild(host);

      player = new YT.Player(host, {
        videoId: ytId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          disablekb: 1, // no keyboard seeking
          // YouTube clip window (whole seconds).
          ...(start !== null ? { start: Math.floor(start) } : {}),
          ...(end !== null ? { end: Math.ceil(end) } : {}),
        },
        events: {
          onStateChange: (e: { data: number }) => {
            if (e.data === 0) {
              endFired = true;
              atEnd = true;
              onEnded(); // ENDED
            }
            // Tell the time tracker whether this video is playing (1 = playing).
            window.dispatchEvent(
              new CustomEvent("lms-media", {
                detail: { id: mediaId, playing: e.data === 1 },
              })
            );
          },
        },
      });

      // YouTube has no "seeking" event, so poll the playhead and pull the
      // viewer back if they jump ahead or change the speed.
      timer = setInterval(() => {
        if (!player?.getCurrentTime) return;
        // Without a clip, an unrestricted player is left alone.
        if (!restrictedRef.current && start === null && end === null) return;
        const t = player.getCurrentTime() as number;
        const action = endOfClipAction({
          currentTime: t,
          end,
          atEnd,
          playing: player.getPlayerState?.() === 1,
        });
        if (action === "pause") {
          player.pauseVideo?.();
          atEnd = true;
          if (!endFired) {
            endFired = true;
            onEnded();
          }
        } else if (action === "restart") {
          // Play pressed after the clip finished: start the clip again.
          atEnd = false;
          endFired = false;
          player.seekTo(start ?? 0, true);
        } else if (atEnd && action === null) {
          // Paused at the end: leave it until the learner presses play.
        } else {
          // Also reached for "rearm": playing again inside/outside the
          // window after the end, so the window is enforced once more.
          // endFired stays true so completion does not fire a second time.
          atEnd = false;
          const back = clampToClip(t, {
            start,
            end,
            restricted: restrictedRef.current,
            max,
            tolerance: SKIP_TOLERANCE,
          });
          if (back !== null) {
            player.seekTo(back, true);
          } else if (t > max) {
            max = t;
          }
        }
        if (
          restrictedRef.current &&
          player.getPlaybackRate?.() !== 1
        ) {
          player.setPlaybackRate?.(1);
        }
      }, 500);
    });

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.dispatchEvent(
        new CustomEvent("lms-media", {
          detail: { id: mediaId, playing: false },
        })
      );
      try {
        player?.destroy?.();
      } catch {
        // ignore
      }
    };
  }, [ytId, onEnded, start, end]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full [&_iframe]:h-full [&_iframe]:w-full"
    />
  );
}
