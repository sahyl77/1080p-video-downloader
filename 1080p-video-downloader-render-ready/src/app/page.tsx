"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Info = {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  site: string | null;
  maxHeight: number;
  heights: number[];
  has1080: boolean;
};

type Job = {
  id: string;
  title: string;
  quality: string;
  status: "queued" | "downloading" | "processing" | "done" | "error";
  progress: number;
  speed: string | null;
  eta: string | null;
  error: string | null;
  filename: string | null;
  size: number | null;
  height: number | null;
};

const QUALITY_OPTIONS = [
  { id: "1080", label: "1080p", sub: "Full HD · MP4" },
  { id: "720", label: "720p", sub: "HD · MP4" },
  { id: "480", label: "480p", sub: "SD · MP4" },
  { id: "360", label: "360p", sub: "Small · MP4" },
  { id: "audio", label: "MP3", sub: "Audio only" },
];

function fmtDuration(s: number | null) {
  if (!s) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

function fmtSize(b: number | null) {
  if (!b) return "";
  const mb = b / 1024 / 1024;
  return mb > 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState("");
  const [quality, setQuality] = useState("1080");
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSaved = useRef<string | null>(null);

  const stopPolling = useCallback(() => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const triggerSave = useCallback((id: string) => {
    const a = document.createElement("a");
    a.href = `/api/jobs/${id}/file`;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, []);

  async function fetchInfo(e?: React.FormEvent) {
    e?.preventDefault();
    if (!url.trim() || loadingInfo) return;
    stopPolling();
    setError(null);
    setInfo(null);
    setJob(null);
    setLoadingInfo(true);
    try {
      const res = await fetch("/api/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not read that link.");
      setInfo(data.info);
      setResolvedUrl(data.url);
      setQuality("1080");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoadingInfo(false);
    }
  }

  async function startDownload() {
    if (!info) return;
    stopPolling();
    setError(null);
    autoSaved.current = null;
    setJob({
      id: "",
      title: info.title,
      quality,
      status: "queued",
      progress: 0,
      speed: null,
      eta: null,
      error: null,
      filename: null,
      size: null,
      height: null,
    });
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: resolvedUrl, title: info.title, quality }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start the download.");
      setJob(data);
      poll.current = setInterval(async () => {
        try {
          const r = await fetch(`/api/jobs/${data.id}`, { cache: "no-store" });
          const j: Job = await r.json();
          if (!r.ok) throw new Error((j as unknown as { error: string }).error);
          setJob(j);
          if (j.status === "done" || j.status === "error") {
            stopPolling();
            if (j.status === "done" && autoSaved.current !== j.id) {
              autoSaved.current = j.id;
              triggerSave(j.id);
            }
          }
        } catch (err) {
          stopPolling();
          setJob(null);
          setError(err instanceof Error ? err.message : "Lost connection to the server.");
        }
      }, 800);
    } catch (err) {
      setJob(null);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  async function pasteFromClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setUrl(t.trim());
    } catch {
      /* clipboard permission denied */
    }
  }

  const busy = job && (job.status === "queued" || job.status === "downloading" || job.status === "processing");
  const lowRes = info && quality === "1080" && !info.has1080;

  return (
    <main className="relative isolate overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 -top-40 -z-10 h-[520px] bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.35),transparent_60%)]" />
      <div className="pointer-events-none absolute -right-40 top-60 -z-10 h-96 w-96 rounded-full bg-fuchsia-600/10 blur-3xl" />

      <div className="mx-auto flex min-h-screen max-w-3xl flex-col px-5 py-10 sm:py-16">
        <header className="mb-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-indigo-500/30">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14" />
            </svg>
          </div>
          <span className="text-lg font-semibold tracking-tight">VidGrab</span>
          <span className="ml-auto rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
            Full HD 1080p
          </span>
        </header>

        <section className="text-center">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Download any video in{" "}
            <span className="bg-gradient-to-r from-indigo-400 to-fuchsia-400 bg-clip-text text-transparent">1080p</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-slate-400">
            Paste a link from YouTube, Vimeo, X, Reddit, TikTok, Facebook and{" "}
            <span className="text-slate-200">1000+ other sites</span>. We pick the best Full HD stream and give you a single MP4 file.
          </p>
        </section>

        <form onSubmit={fetchInfo} className="mt-9">
          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2 shadow-2xl shadow-black/40 backdrop-blur sm:flex-row">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste video link here…  https://"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl bg-transparent px-4 py-3.5 text-base text-white placeholder:text-slate-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={pasteFromClipboard}
                className="rounded-xl border border-white/10 px-4 py-3 text-sm font-medium text-slate-200 transition hover:bg-white/10"
              >
                Paste
              </button>
              <button
                type="submit"
                disabled={loadingInfo || !url.trim()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
              >
                {loadingInfo ? (
                  <>
                    <Spinner /> Checking…
                  </>
                ) : (
                  "Get video"
                )}
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div role="alert" className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}

        {info && (
          <section className="mt-8 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] shadow-2xl shadow-black/40">
            <div className="flex flex-col gap-5 p-5 sm:flex-row">
              <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-black/60 sm:w-60">
                {info.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={info.thumbnail} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-600">No preview</div>
                )}
                {info.duration ? (
                  <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium">
                    {fmtDuration(info.duration)}
                  </span>
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="line-clamp-3 text-lg font-semibold leading-snug">{info.title}</h2>
                <p className="mt-1 text-sm text-slate-400">
                  {[info.uploader, info.site].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  {info.maxHeight > 0 && (
                    <span
                      className={`rounded-full px-2.5 py-1 font-medium ${
                        info.has1080 ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {info.has1080 ? `Up to ${info.maxHeight}p available` : `Max quality: ${info.maxHeight}p`}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-white/10 p-5">
              <p className="mb-3 text-xs font-medium uppercase tracking-wider text-slate-500">Quality</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    disabled={!!busy}
                    onClick={() => setQuality(q.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-60 ${
                      quality === q.id
                        ? "border-indigo-400 bg-indigo-500/15 ring-1 ring-indigo-400/60"
                        : "border-white/10 hover:bg-white/5"
                    }`}
                  >
                    <div className="text-sm font-semibold">{q.label}</div>
                    <div className="text-xs text-slate-400">{q.sub}</div>
                  </button>
                ))}
              </div>

              {lowRes && (
                <p className="mt-3 text-sm text-amber-300/90">
                  This video isn&apos;t published in 1080p. You&apos;ll get the best quality available ({info.maxHeight}p).
                </p>
              )}

              {!job || job.status === "error" ? (
                <button
                  onClick={startDownload}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-6 py-3.5 text-base font-semibold shadow-lg shadow-indigo-500/30 transition hover:brightness-110"
                >
                  <DownloadIcon /> Download {quality === "audio" ? "MP3" : `${quality}p MP4`}
                </button>
              ) : null}

              {job && (
                <div className="mt-5">
                  {job.status === "error" ? (
                    <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                      {job.error || "The download failed."}
                    </div>
                  ) : job.status === "done" ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                      <div className="flex items-center gap-2 text-sm font-medium text-emerald-300">
                        <CheckIcon /> Ready
                        {job.height ? <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 text-xs">{job.height}p</span> : null}
                        {job.size ? <span className="text-emerald-200/70">· {fmtSize(job.size)}</span> : null}
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-400">{job.filename}</p>
                      <a
                        href={`/api/jobs/${job.id}/file`}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400"
                      >
                        <DownloadIcon /> Save file again
                      </a>
                    </div>
                  ) : (
                    <div>
                      <div className="mb-2 flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 text-slate-200">
                          <Spinner />
                          {job.status === "processing"
                            ? "Merging video & audio…"
                            : job.status === "queued"
                              ? "Starting…"
                              : "Downloading…"}
                        </span>
                        <span className="tabular-nums text-slate-400">
                          {Math.floor(job.progress)}%{job.speed ? ` · ${job.speed}` : ""}
                          {job.eta ? ` · ETA ${job.eta}` : ""}
                        </span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all duration-500"
                          style={{ width: `${Math.max(job.progress, 2)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        <section className="mt-14 grid gap-4 sm:grid-cols-3">
          {[
            ["1", "Paste the link", "Copy the video URL from any supported site."],
            ["2", "Pick 1080p", "Full HD is selected by default, with video and audio merged."],
            ["3", "Save the MP4", "Your download starts automatically when it's ready."],
          ].map(([n, t, d]) => (
            <div key={n} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <div className="mb-3 flex h-7 w-7 items-center justify-center rounded-full bg-indigo-500/20 text-sm font-semibold text-indigo-300">
                {n}
              </div>
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-slate-400">{d}</p>
            </div>
          ))}
        </section>

        <footer className="mt-auto pt-12 text-center text-xs text-slate-500">
          Only download content you own or have permission to save. Respect copyright and each site&apos;s terms of service.
          DRM-protected and private videos are not supported.
        </footer>
      </div>
    </main>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}
