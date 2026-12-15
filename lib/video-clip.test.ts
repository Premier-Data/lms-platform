import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import vi from "../messages/vi.json";
import {
  clampToClip,
  clipLength,
  formatClipTime,
  hasReachedClipEnd,
  endOfClipAction,
  isClippableVideoUrl,
  parseClipTime,
  parseVideoBlock,
  serializeVideoBlock,
  validateClip,
} from "./video-clip";

describe("parseClipTime", () => {
  it("accepts plain seconds, mm:ss and h:mm:ss", () => {
    expect(parseClipTime("90")).toEqual({ ok: true, value: 90 });
    expect(parseClipTime("1:30")).toEqual({ ok: true, value: 90 });
    expect(parseClipTime("01:05")).toEqual({ ok: true, value: 65 });
    expect(parseClipTime("1:02:03")).toEqual({ ok: true, value: 3723 });
    expect(parseClipTime(" 0 ")).toEqual({ ok: true, value: 0 });
  });
  it("treats empty as not set", () => {
    expect(parseClipTime("")).toEqual({ ok: true, value: null });
    expect(parseClipTime("   ")).toEqual({ ok: true, value: null });
  });
  it("rejects bad input", () => {
    expect(parseClipTime("-5")).toEqual({ ok: false, error: "negative" });
    expect(parseClipTime("abc")).toEqual({ ok: false, error: "invalid" });
    expect(parseClipTime("1:75")).toEqual({ ok: false, error: "invalid" });
    expect(parseClipTime("1:2:3:4")).toEqual({ ok: false, error: "invalid" });
    expect(parseClipTime("1.5")).toEqual({ ok: false, error: "invalid" });
    expect(parseClipTime("1:")).toEqual({ ok: false, error: "invalid" });
  });
});

describe("formatClipTime", () => {
  it("formats and round-trips", () => {
    expect(formatClipTime(null)).toBe("");
    expect(formatClipTime(90)).toBe("1:30");
    expect(formatClipTime(5)).toBe("0:05");
    expect(formatClipTime(3723)).toBe("1:02:03");
    for (const s of [0, 59, 60, 3599, 3600, 7322]) {
      expect(parseClipTime(formatClipTime(s))).toEqual({ ok: true, value: s });
    }
  });
});

describe("validateClip", () => {
  it("allows empty, start only, end only and a proper range", () => {
    expect(validateClip(null, null)).toBeNull();
    expect(validateClip(10, null)).toBeNull();
    expect(validateClip(null, 10)).toBeNull();
    expect(validateClip(10, 20)).toBeNull();
  });
  it("rejects end <= start and negatives", () => {
    expect(validateClip(20, 20)).toBe("endBeforeStart");
    expect(validateClip(30, 20)).toBe("endBeforeStart");
    expect(validateClip(null, 0)).toBe("endBeforeStart");
    expect(validateClip(-1, 5)).toBe("negative");
    expect(validateClip(0, -5)).toBe("negative");
  });
});

describe("stored shape", () => {
  it("keeps a plain URL when there is no clip (existing blocks unchanged)", () => {
    const url = "https://www.youtube.com/watch?v=abc";
    expect(parseVideoBlock(url)).toEqual({ url, start: null, end: null });
    expect(serializeVideoBlock({ url, start: null, end: null })).toBe(url);
    expect(parseVideoBlock("")).toEqual({ url: "", start: null, end: null });
    expect(parseVideoBlock(null)).toEqual({ url: "", start: null, end: null });
  });
  it("stores a clip as JSON and reads it back", () => {
    const s = serializeVideoBlock({ url: "https://youtu.be/abc", start: 30, end: 95 });
    expect(JSON.parse(s)).toEqual({ url: "https://youtu.be/abc", start: 30, end: 95 });
    expect(parseVideoBlock(s)).toEqual({ url: "https://youtu.be/abc", start: 30, end: 95 });
  });
  it("stores only the side that is set", () => {
    const s = serializeVideoBlock({ url: "u", start: null, end: 10 });
    expect(JSON.parse(s)).toEqual({ url: "u", end: 10 });
    expect(parseVideoBlock(s)).toEqual({ url: "u", start: null, end: 10 });
  });
  it("drops the clip when the URL is empty", () => {
    expect(serializeVideoBlock({ url: " ", start: 1, end: 2 })).toBe("");
  });
  it("ignores an invalid stored clip and bad JSON", () => {
    expect(parseVideoBlock('{"url":"u","start":50,"end":10}')).toEqual({
      url: "u",
      start: null,
      end: null,
    });
    expect(parseVideoBlock('{"url":"u","start":"x"}')).toEqual({
      url: "u",
      start: null,
      end: null,
    });
    expect(parseVideoBlock("{not json")).toEqual({
      url: "{not json",
      start: null,
      end: null,
    });
  });
});

describe("clip-aware completion", () => {
  it("clip length uses start to end, not the full video", () => {
    expect(clipLength(30, 95, 600)).toBe(65);
    expect(clipLength(null, 95, 600)).toBe(95);
    expect(clipLength(30, null, 600)).toBe(570);
    expect(clipLength(null, null, 600)).toBe(600);
    expect(clipLength(30, null)).toBeNull();
  });
  it("completes on reaching the end time, never before", () => {
    expect(hasReachedClipEnd(94, 95)).toBe(false);
    expect(hasReachedClipEnd(94.95, 95)).toBe(true);
    expect(hasReachedClipEnd(96, 95)).toBe(true);
    // No end time: completion is left to the player's natural "ended" event.
    expect(hasReachedClipEnd(9999, null)).toBe(false);
  });
  const opts = { start: 30, end: 95, restricted: true, max: 50, tolerance: 1.5 };
  it("pulls the playhead back inside the clip window", () => {
    expect(clampToClip(10, opts)).toBe(30);
    expect(clampToClip(200, { ...opts, restricted: false })).toBe(95);
    expect(clampToClip(60, { ...opts, restricted: false })).toBeNull();
  });
  it("blocks skipping ahead of the furthest watched point when restricted", () => {
    expect(clampToClip(80, opts)).toBe(50);
    expect(clampToClip(51, opts)).toBeNull();
    expect(clampToClip(40, opts)).toBeNull(); // rewinding inside the clip is fine
  });
  it("treats the clip start as the watched floor", () => {
    expect(clampToClip(45, { ...opts, max: 0 })).toBe(30);
  });
});

describe("video clip messages", () => {
  it("has the same clip keys in en and vi", () => {
    const keys = (o: Record<string, string>) =>
      Object.keys(o).filter((k) => k.startsWith("clip")).sort();
    const e = (en as unknown as { video: Record<string, string> }).video;
    const v = (vi as unknown as { video: Record<string, string> }).video;
    expect(keys(e).length).toBeGreaterThanOrEqual(8);
    expect(keys(v)).toEqual(keys(e));
    for (const k of keys(v)) expect(v[k].length).toBeGreaterThan(0);
  });
});

describe("endOfClipAction", () => {
  const base = { end: 95, atEnd: false, playing: true };
  it("does nothing before the end", () => {
    expect(endOfClipAction({ ...base, currentTime: 50 })).toBeNull();
  });
  it("pauses when the end is first reached", () => {
    expect(endOfClipAction({ ...base, currentTime: 95 })).toBe("pause");
  });
  it("restarts when play is pressed after the end", () => {
    expect(endOfClipAction({ ...base, currentTime: 95, atEnd: true })).toBe("restart");
  });
  it("stays put while paused at the end", () => {
    expect(endOfClipAction({ ...base, currentTime: 95, atEnd: true, playing: false })).toBeNull();
  });
  it("re-arms when the learner scrubs back below the end and plays", () => {
    expect(endOfClipAction({ ...base, currentTime: 10, atEnd: true })).toBe("rearm");
    expect(endOfClipAction({ ...base, currentTime: 0, atEnd: true })).toBe("rearm");
  });
  it("does not re-arm while paused after scrubbing back", () => {
    expect(endOfClipAction({ ...base, currentTime: 10, atEnd: true, playing: false })).toBeNull();
  });
  it("does not re-arm when the clip has not ended", () => {
    expect(endOfClipAction({ ...base, currentTime: 10, atEnd: false })).toBeNull();
  });
  it("never acts without an end time", () => {
    expect(endOfClipAction({ ...base, end: null, currentTime: 500 })).toBeNull();
  });
});

describe("isClippableVideoUrl", () => {
  it("accepts YouTube links and direct video files", () => {
    expect(isClippableVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isClippableVideoUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(isClippableVideoUrl("https://cdn.example.com/lesson-videos/a.MP4")).toBe(true);
    expect(isClippableVideoUrl("https://cdn.example.com/a.webm?x=1")).toBe(true);
  });
  it("rejects other embeds and empty input", () => {
    expect(isClippableVideoUrl("https://vimeo.com/123456")).toBe(false);
    expect(isClippableVideoUrl("https://example.com/page")).toBe(false);
    expect(isClippableVideoUrl("")).toBe(false);
  });
});
