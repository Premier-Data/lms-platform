"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Loader2, Save } from "lucide-react";

type Kind = "specific_stats" | "golden_accuracy" | "practice";
type Template = { id: string; name: string };
type Sport = { id: string; name: string; templates: Template[] };
type Round = { id: string; name: string };

export type ItemFormValues = {
  id?: string;
  kind: Kind;
  sport_id: string | null;
  title: string;
  round_id: string | null;
  category_id: string | null;
  video_url: string | null;
  /** Coder fixture ID (the FIXTURE column of the Coder Games list). */
  fixture_uid?: number | null;
};

type FixtureInfo = {
  uid: number;
  competitionName: string;
  sport: string;
  round: string | null;
  date: string;
  time: string;
  homeTeam: string;
  awayTeam: string;
};
// "ok": confirmed. "bad": invalid or unknown ID (blocks saving). "unchecked": API unreachable (saving allowed).
type FixtureCheck =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "ok"; fixture: FixtureInfo }
  | { state: "bad"; error: string }
  | { state: "unchecked"; error: string };

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: "specific_stats", label: "Specific stat check" },
  { value: "golden_accuracy", label: "Golden game" },
  { value: "practice", label: "Practice game" },
];

const inputCls =
  "w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-pd-red";
const labelCls = "mb-1.5 block text-sm font-medium text-slate-700";

export function AccuracyItemForm({ item }: { item?: ItemFormValues }) {
  const router = useRouter();
  const t = useTranslations("accuracyBuilder");
  const [sportId, setSportId] = useState(item?.sport_id ?? "");
  const [sports, setSports] = useState<Sport[]>([]);
  const [kind, setKind] = useState<Kind>(item?.kind ?? "specific_stats");
  const [title, setTitle] = useState(item?.title ?? "");
  const [roundId, setRoundId] = useState(item?.round_id ?? "");
  const [categoryId, setCategoryId] = useState(item?.category_id ?? "");
  const [videoUrl, setVideoUrl] = useState(item?.video_url ?? "");
  const [fixtureUid, setFixtureUid] = useState(item?.fixture_uid ? String(item.fixture_uid) : "");
  const [fixtureLookup, setFixtureLookup] = useState<{ value: string; result: FixtureCheck } | null>(null);
  const [warning, setWarning] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [rounds, setRounds] = useState<Round[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/accuracy/rounds")
      .then((r) => r.json())
      .then((d) => {
        if (active) setRounds((d.rounds as Round[]) ?? []);
      })
      .catch(() => {});
    fetch("/api/admin/accuracy/sports")
      .then((r) => r.json())
      .then((d) => {
        if (active) setSports((d.sports as Sport[]) ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Look the fixture up (debounced) so the admin sees the teams, date and competition before saving.
  const fixtureValue = fixtureUid.trim();
  const fixtureFormatOk = /^\d{1,10}$/.test(fixtureValue) && Number(fixtureValue) > 0;
  useEffect(() => {
    if (!fixtureValue || !fixtureFormatOk) return;
    let active = true;
    const timer = setTimeout(() => {
      const done = (result: FixtureCheck) => {
        if (active) setFixtureLookup({ value: fixtureValue, result });
      };
      fetch(`/api/admin/accuracy/coder/fixture?uid=${fixtureValue}`)
        .then(async (r) => ({ r, d: await r.json().catch(() => ({})) }))
        .then(({ r, d }) => {
          if (r.ok) done({ state: "ok", fixture: d.fixture as FixtureInfo });
          else if (d.kind === "unavailable") done({ state: "unchecked", error: (d.error as string) ?? "" });
          else done({ state: "bad", error: (d.error as string) ?? "Could not check the fixture ID" });
        })
        .catch(() => done({ state: "unchecked", error: "" }));
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fixtureValue, fixtureFormatOk]);
  const fixtureCheck: FixtureCheck = !fixtureValue
    ? { state: "idle" }
    : !fixtureFormatOk
      ? { state: "bad", error: "The fixture ID must be a positive whole number." }
      : fixtureLookup?.value === fixtureValue
        ? fixtureLookup.result
        : { state: "checking" };
  const templates = sports.find((s) => s.id === sportId)?.templates ?? [];
  const specific = kind === "specific_stats";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError("");
    setWarning("");
    const res = await fetch("/api/admin/accuracy/items", {
      method: item?.id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item?.id,
        kind,
        sport_id: sportId,
        title,
        round_id: specific ? roundId || null : null,
        category_id: specific ? categoryId || null : null,
        video_url: videoUrl || null,
        // Sent only when changed. The server checks it with the Coder API and works out the match slug.
        ...(fixtureUid.trim() !== (item?.fixture_uid ? String(item.fixture_uid) : "")
          ? { fixture_uid: fixtureUid.trim() || null }
          : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Could not save the item");
      return;
    }
    const newId = (data.item as { id?: string } | undefined)?.id ?? "";
    if (typeof data.warning === "string" && data.warning) setWarning(data.warning);
    if (item?.id) {
      setSaved(true);
      router.refresh();
    } else if (data.warning) {
      // Stay on the form so the warning is read, with a way into the new item.
      setCreatedId(newId);
    } else {
      router.push(`/admin/accuracy/${newId}`);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div>
        <label className={labelCls}>Title</label>
        <input
          className={inputCls}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Round 1 Scoring"
          required
        />
      </div>
      <div>
        <label className={labelCls}>{t("itemSport")}</label>
        <select
          className={inputCls}
          value={sportId}
          onChange={(e) => {
            setSportId(e.target.value);
            setCategoryId("");
          }}
          required
        >
          <option value="">{t("selectSport")}</option>
          {sports.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls}>Type</label>
        <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KIND_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {specific && (
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label className={labelCls}>{t("itemRound")}</label>
            <select
              className={inputCls}
              value={roundId}
              onChange={(e) => setRoundId(e.target.value)}
              required
            >
              <option value="">{t("itemSelectRound")}</option>
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>{t("itemTemplate")}</label>
            <select
              className={inputCls}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={!sportId}
              required
            >
              <option value="">{sportId ? t("itemSelectTemplate") : t("itemPickSportFirst")}</option>
              {templates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {sportId && templates.length === 0 && (
            <p className="text-sm text-slate-500 md:col-span-2">{t("itemNoTemplatesForSport")}</p>
          )}
          {rounds.length === 0 && (
            <p className="text-sm text-slate-500 md:col-span-2">
              {t("itemNoRounds")}{" "}
              <Link href="/admin/accuracy/structure" className="font-medium text-pd-red hover:underline">
                {t("linkLabel")}
              </Link>
            </p>
          )}
        </div>
      )}
      {!specific && <p className="text-sm text-slate-500">{t("itemSportOnlyNote")}</p>}
      <div>
        <label className={labelCls}>Game video URL</label>
        <input
          className={inputCls}
          type="url"
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://video.premierdata.com.au/..."
        />
      </div>
      <div>
        <label className={labelCls}>{t("itemFixtureId")}</label>
        <input
          className={inputCls}
          inputMode="numeric"
          value={fixtureUid}
          onChange={(e) => setFixtureUid(e.target.value)}
          placeholder="32797"
        />
        <p className="mt-1 text-xs text-slate-500">{t("itemFixtureIdHint")}</p>
        {fixtureCheck.state === "checking" && <p className="mt-1 text-sm text-slate-500">{t("itemFixtureChecking")}</p>}
        {fixtureCheck.state === "ok" && (
          <p className="mt-1 text-sm text-green-700">
            {fixtureCheck.fixture.homeTeam} v {fixtureCheck.fixture.awayTeam} · {fixtureCheck.fixture.date}{" "}
            {fixtureCheck.fixture.time} · {fixtureCheck.fixture.competitionName}
            {fixtureCheck.fixture.round ? ` (round ${fixtureCheck.fixture.round})` : ""}
          </p>
        )}
        {fixtureCheck.state === "bad" && <p className="mt-1 text-sm text-red-600">{fixtureCheck.error}</p>}
        {fixtureCheck.state === "unchecked" && <p className="mt-1 text-sm text-amber-700">{t("itemFixtureUnchecked")}</p>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {warning && (
        <p className="text-sm text-amber-700">
          {warning}{" "}
          {createdId && (
            <Link href={`/admin/accuracy/${createdId}`} className="font-medium underline">
              {t("itemFixtureOpen")}
            </Link>
          )}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving || !title.trim() || !sportId || fixtureCheck.state === "bad" || !!createdId}
          className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {item?.id ? "Save changes" : "Create item"}
        </button>
        {saved && <span className="text-sm text-green-700">Saved</span>}
      </div>
    </form>
  );
}
