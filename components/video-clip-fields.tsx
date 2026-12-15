"use client";

import { useState } from "react";
import { Scissors } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  formatClipTime,
  parseClipTime,
  validateClip,
  type ClipError,
} from "@/lib/video-clip";

type Props = {
  start: number | null;
  end: number | null;
  disabled?: boolean;
  /** true when the URL is set but cannot be clipped (e.g. Vimeo) */
  unsupported?: boolean;
  /** called only with a valid pair (either side may be null) */
  onChange: (start: number | null, end: number | null) => void;
};

/** Optional start/end time inputs for a URL video block. */
export function VideoClipFields({
  start,
  end,
  disabled,
  unsupported,
  onChange,
}: Props) {
  const tr = useTranslations("video");
  const [startText, setStartText] = useState(formatClipTime(start));
  const [endText, setEndText] = useState(formatClipTime(end));
  const [error, setError] = useState<ClipError | null>(null);

  function update(nextStart: string, nextEnd: string) {
    setStartText(nextStart);
    setEndText(nextEnd);
    const s = parseClipTime(nextStart);
    const e = parseClipTime(nextEnd);
    if (!s.ok) return setError(s.error);
    if (!e.ok) return setError(e.error);
    const problem = validateClip(s.value, e.value);
    setError(problem);
    // Invalid input is never saved: the last valid clip stays stored.
    if (!problem) onChange(s.value, e.value);
  }

  const off = disabled || unsupported;
  const inputCls =
    "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-slate-900 disabled:bg-slate-50";

  return (
    <div>
      <label className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
        <Scissors size={16} />
        {tr("clipTitle")}{" "}
        <span className="font-normal text-slate-400">{tr("clipHint")}</span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <span className="mb-1 block text-xs text-slate-500">
            {tr("clipStart")}
          </span>
          <input
            value={startText}
            disabled={off}
            onChange={(ev) => update(ev.target.value, endText)}
            placeholder={tr("clipPlaceholder")}
            inputMode="numeric"
            className={inputCls}
          />
        </div>
        <div>
          <span className="mb-1 block text-xs text-slate-500">
            {tr("clipEnd")}
          </span>
          <input
            value={endText}
            disabled={off}
            onChange={(ev) => update(startText, ev.target.value)}
            placeholder={tr("clipPlaceholder")}
            inputMode="numeric"
            className={inputCls}
          />
        </div>
      </div>
      {unsupported && (
        <p className="mt-2 text-xs text-amber-600">{tr("clipUnsupported")}</p>
      )}
      {error && !unsupported && (
        <p className="mt-2 text-xs text-red-600">
          {tr(`clipError_${error}`)} {tr("clipNotSaved")}
        </p>
      )}
    </div>
  );
}
