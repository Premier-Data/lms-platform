/**
 * Optional start/end clip for a lesson "video" block.
 *
 * Storage: `lesson_blocks.content` for a video block stays a plain URL string
 * when there is no clip (so every existing block is unchanged). When a clip is
 * set it is a JSON string: {"url": "...", "start": 30, "end": 95} (seconds,
 * either of start/end may be omitted). No DB migration is needed because the
 * column already holds arbitrary strings.
 */

import { parseYouTubeId } from "@/lib/coding-drill";

export type VideoBlockData = {
  url: string;
  /** clip start in whole seconds, null = from the beginning */
  start: number | null;
  /** clip end in whole seconds, null = to the end of the video */
  end: number | null;
};

export type ClipError = "invalid" | "negative" | "endBeforeStart";

/** Parse the stored block content (plain URL or JSON) into its parts. */
export function parseVideoBlock(content: string | null | undefined): VideoBlockData {
  const raw = (content ?? "").trim();
  if (raw.startsWith("{")) {
    try {
      const o = JSON.parse(raw) as Record<string, unknown>;
      const url = typeof o.url === "string" ? o.url : "";
      const start = cleanSeconds(o.start);
      const end = cleanSeconds(o.end);
      // Ignore a clip that makes no sense rather than breaking playback.
      if (validateClip(start, end)) return { url, start: null, end: null };
      return { url, start, end };
    } catch {
      // fall through: treat as a plain URL
    }
  }
  return { url: raw, start: null, end: null };
}

/** Serialize back to the stored string. No clip -> the bare URL. */
export function serializeVideoBlock(data: VideoBlockData): string {
  const url = data.url.trim();
  if (!url) return "";
  const start = cleanSeconds(data.start);
  const end = cleanSeconds(data.end);
  if (start === null && end === null) return url;
  const out: Record<string, unknown> = { url };
  if (start !== null) out.start = start;
  if (end !== null) out.end = end;
  return JSON.stringify(out);
}

function cleanSeconds(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return Math.floor(v);
}

/**
 * Parse "90", "1:30", "01:30" or "1:02:03" into whole seconds.
 * Empty input is valid and means "not set" (value null).
 */
export function parseClipTime(
  input: string
): { ok: true; value: number | null } | { ok: false; error: ClipError } {
  const s = input.trim();
  if (s === "") return { ok: true, value: null };
  if (s.startsWith("-")) return { ok: false, error: "negative" };
  const parts = s.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p.trim()))) {
    return { ok: false, error: "invalid" };
  }
  const nums = parts.map((p) => parseInt(p.trim(), 10));
  // mm:ss and h:mm:ss: the minutes/seconds fields must be below 60.
  if (nums.length > 1 && nums.slice(1).some((n) => n >= 60)) {
    return { ok: false, error: "invalid" };
  }
  const value = nums.reduce((acc, n) => acc * 60 + n, 0);
  return { ok: true, value };
}

/** Format seconds as m:ss or h:mm:ss (null/empty -> ""). */
export function formatClipTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "";
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const ss = String(sec).padStart(2, "0");
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  return `${m}:${ss}`;
}

/** Returns an error code when the pair is not a valid clip, else null. */
export function validateClip(
  start: number | null,
  end: number | null
): ClipError | null {
  if ((start !== null && start < 0) || (end !== null && end < 0)) return "negative";
  if (end !== null && end <= (start ?? 0)) return "endBeforeStart";
  return null;
}

/** Clip length in seconds, or null when it can't be known (no end and no duration). */
export function clipLength(
  start: number | null,
  end: number | null,
  videoDuration?: number | null
): number | null {
  const from = start ?? 0;
  const to = end ?? (videoDuration && videoDuration > 0 ? videoDuration : null);
  if (to === null) return null;
  return Math.max(0, to - from);
}

const END_EPSILON = 0.1;

/** True once playback has reached the clip's end time (needs an end time). */
export function hasReachedClipEnd(currentTime: number, end: number | null): boolean {
  return end !== null && currentTime >= end - END_EPSILON;
}

/**
 * Where a seek/playhead position should be put back to, or null if it is fine.
 * Learners may not leave [start, end]; while `restricted` they also may not go
 * past the furthest point already watched (`max`).
 */
export function clampToClip(
  t: number,
  opts: {
    start: number | null;
    end: number | null;
    restricted: boolean;
    /** furthest legitimately watched position */
    max: number;
    /** how far past `max` playback may drift before it counts as a skip */
    tolerance: number;
  }
): number | null {
  const start = opts.start ?? 0;
  if (t < start - 0.5) return start;
  if (opts.end !== null && t > opts.end + opts.tolerance) return opts.end;
  if (opts.restricted && t - Math.max(opts.max, start) > opts.tolerance) {
    return Math.max(opts.max, start);
  }
  return null;
}

/**
 * What the YouTube poll should do at the clip end. `atEnd` is true once the
 * clip has already finished (paused or ended) and not been restarted.
 * "restart" = the learner pressed play after the end: go back to the start.
 * "rearm" = the learner scrubbed back below the end and is playing: clear
 * `atEnd` and enforce the clip window again (without firing completion twice).
 */
export function endOfClipAction(opts: {
  currentTime: number;
  end: number | null;
  atEnd: boolean;
  playing: boolean;
}): "pause" | "restart" | "rearm" | null {
  if (!hasReachedClipEnd(opts.currentTime, opts.end)) {
    return opts.atEnd && opts.playing ? "rearm" : null;
  }
  if (!opts.atEnd) return "pause";
  return opts.playing ? "restart" : null;
}

const DIRECT_VIDEO_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov)$/i;

/** True for URLs the player can clip: YouTube links and direct video files. */
export function isClippableVideoUrl(url: string): boolean {
  const raw = url.trim();
  if (!raw) return false;
  if (parseYouTubeId(raw)) return true;
  try {
    return DIRECT_VIDEO_EXT.test(new URL(raw).pathname);
  } catch {
    return DIRECT_VIDEO_EXT.test(raw.split(/[?#]/)[0]);
  }
}