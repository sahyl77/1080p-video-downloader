import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/* -------------------------------------------------------------------------- */
/*  yt-dlp + ffmpeg binaries                                                  */
/* -------------------------------------------------------------------------- */

const BIN_DIR = path.join(os.tmpdir(), "vidgrab-bin");
const WORK_DIR = path.join(os.tmpdir(), "vidgrab-downloads");
const FILE_TTL_MS = 30 * 60 * 1000;
const JOB_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_RUNNING_JOBS = 3;

function assetName(): string {
  const { platform, arch } = process;
  if (platform === "win32") return "yt-dlp.exe";
  if (platform === "darwin") return "yt-dlp_macos";
  if (platform === "linux") return arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  return "yt-dlp";
}

function runQuick(bin: string, args: string[], timeoutMs = 20000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    let out = "";
    try {
      const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("error", () => {
        clearTimeout(timer);
        resolve({ code: -1, out });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, out });
      });
    } catch {
      resolve({ code: -1, out });
    }
  });
}

async function downloadBinary(asset: string, dest: string) {
  const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, {
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`Could not fetch the video engine (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o755 });
  fs.renameSync(tmp, dest);
}

const g = globalThis as unknown as {
  __ytdlpPath?: Promise<string>;
  __jobs?: Map<string, Job>;
};

async function resolveYtDlp(): Promise<string> {
  fs.mkdirSync(BIN_DIR, { recursive: true });

  // Prefer a system-wide install if there is one.
  const system = await runQuick("yt-dlp", ["--version"], 8000);
  if (system.code === 0) return "yt-dlp";

  for (const asset of [assetName(), "yt-dlp"]) {
    const dest = path.join(BIN_DIR, asset);
    if (!fs.existsSync(dest)) {
      try {
        await downloadBinary(asset, dest);
      } catch (e) {
        if (asset === "yt-dlp") throw e;
        continue;
      }
    }
    const check = await runQuick(dest, ["--version"], 30000);
    if (check.code === 0) return dest;
    try {
      fs.unlinkSync(dest);
    } catch {
      /* ignore */
    }
  }
  throw new Error("The video engine (yt-dlp) could not be started on this server.");
}

export function getYtDlp(): Promise<string> {
  if (!g.__ytdlpPath) {
    g.__ytdlpPath = resolveYtDlp().catch((e) => {
      g.__ytdlpPath = undefined;
      throw e;
    });
  }
  return g.__ytdlpPath;
}

function getFfmpeg(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require("ffmpeg-static") as string | null;
    if (p && fs.existsSync(p)) return p;
  } catch {
    /* fall through */
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  URL validation (blocks local / private network targets)                   */
/* -------------------------------------------------------------------------- */

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::") return true;
    if (l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80")) return true;
    const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
  }
  return false;
}

export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function validateUrl(raw: unknown): Promise<string> {
  if (typeof raw !== "string" || !raw.trim()) throw new UserError("Please paste a video link.");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UserError("That doesn't look like a valid link. Make sure it starts with https://");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UserError("Only http(s) links are supported.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UserError("Local addresses are not allowed.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new UserError("Private network addresses are not allowed.");
  } else {
    try {
      const addrs = await dns.lookup(host, { all: true });
      if (addrs.some((a) => isPrivateIp(a.address))) {
        throw new UserError("Private network addresses are not allowed.");
      }
    } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError("Could not find that website. Check the link and try again.");
    }
  }
  return url.toString();
}

/* -------------------------------------------------------------------------- */
/*  Video metadata                                                            */
/* -------------------------------------------------------------------------- */

export type VideoInfo = {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  site: string | null;
  maxHeight: number;
  heights: number[];
  has1080: boolean;
};

function friendlyError(raw: string): string {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const errLine = [...lines].reverse().find((l) => l.startsWith("ERROR:")) ?? lines[lines.length - 1] ?? "";
  const msg = errLine.replace(/^ERROR:\s*/, "").replace(/\[[^\]]+\]\s*/, "");
  if (/unsupported url/i.test(errLine)) return "This link isn't supported or doesn't contain a downloadable video.";
  if (/sign in|confirm you.re not a bot|login required|logged-in|log in|private video|cookies/i.test(errLine))
    return "This video requires a login or is blocked for automated access, so it can't be downloaded.";
  if (/drm/i.test(errLine)) return "This video is DRM-protected and can't be downloaded.";
  if (/not available|unavailable|removed|geo/i.test(errLine)) return "This video is unavailable (removed, private or region-locked).";
  return msg ? msg.slice(0, 300) : "Something went wrong while reading that link.";
}

export async function getInfo(url: string): Promise<VideoInfo> {
  const bin = await getYtDlp();
  const args = [
    "-J",
    "--no-playlist",
    "--no-warnings",
    "--no-colors",
    "--socket-timeout",
    "20",
    "--js-runtimes",
    "node",
    "--",
    url,
  ];
  const { code, out } = await new Promise<{ code: number | null; out: string }>((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => child.kill("SIGKILL"), 60000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: `ERROR: ${e.message}` });
    });
    child.on("close", (c) => {
      clearTimeout(timer);
      resolve({ code: c, out: c === 0 ? stdout : stderr });
    });
  });

  if (code !== 0) throw new UserError(friendlyError(out), 422);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any;
  try {
    data = JSON.parse(out);
  } catch {
    throw new UserError("Could not read information about that video.", 422);
  }
  if (data?._type === "playlist" && Array.isArray(data.entries) && data.entries[0]) data = data.entries[0];

  const heights = Array.from(
    new Set<number>(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((data.formats ?? []) as any[])
        .filter((f) => f.vcodec && f.vcodec !== "none" && typeof f.height === "number")
        .map((f) => f.height as number),
    ),
  ).sort((a, b) => b - a);
  const maxHeight = heights[0] ?? (typeof data.height === "number" ? data.height : 0);

  return {
    title: String(data.title ?? "video"),
    thumbnail: typeof data.thumbnail === "string" ? data.thumbnail : null,
    duration: typeof data.duration === "number" ? data.duration : null,
    uploader: data.uploader ?? data.channel ?? null,
    site: data.extractor_key ?? null,
    maxHeight,
    heights,
    has1080: heights.some((h) => h >= 1080),
  };
}

/* -------------------------------------------------------------------------- */
/*  Download jobs                                                             */
/* -------------------------------------------------------------------------- */

export type Quality = "1080" | "720" | "480" | "360" | "audio";
export const QUALITIES: Quality[] = ["1080", "720", "480", "360", "audio"];

export type JobStatus = "queued" | "downloading" | "processing" | "done" | "error";

export type Job = {
  id: string;
  url: string;
  title: string;
  quality: Quality;
  status: JobStatus;
  progress: number;
  speed: string | null;
  eta: string | null;
  error: string | null;
  file: string | null;
  filename: string | null;
  size: number | null;
  height: number | null;
  createdAt: number;
  child?: ChildProcess;
};

function jobs(): Map<string, Job> {
  if (!g.__jobs) g.__jobs = new Map();
  return g.__jobs;
}

export function getJob(id: string): Job | undefined {
  return jobs().get(id);
}

export function publicJob(j: Job) {
  return {
    id: j.id,
    title: j.title,
    quality: j.quality,
    status: j.status,
    progress: Math.round(j.progress * 10) / 10,
    speed: j.speed,
    eta: j.eta,
    error: j.error,
    filename: j.filename,
    size: j.size,
    height: j.height,
  };
}

function sanitizeFilename(s: string): string {
  const cleaned = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || "video";
}

function scheduleCleanup(job: Job) {
  const t = setTimeout(() => {
    if (job.file) fs.rm(job.file, { force: true }, () => {});
    jobs().delete(job.id);
  }, FILE_TTL_MS);
  t.unref?.();
}

function buildArgs(job: Job, ffmpeg: string | null): string[] {
  const args = [
    "--no-playlist",
    "--newline",
    "--progress",
    "--no-warnings",
    "--no-colors",
    "--no-mtime",
    "--socket-timeout",
    "30",
    "--retries",
    "5",
    "--fragment-retries",
    "5",
    "--concurrent-fragments",
    "4",
    "--js-runtimes",
    "node",
    "-o",
    path.join(WORK_DIR, `${job.id}.%(ext)s`),
  ];
  if (ffmpeg) args.push("--ffmpeg-location", ffmpeg);

  if (job.quality === "audio") {
    args.push("-f", "bestaudio/best");
    if (ffmpeg) args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
  } else {
    const h = Number(job.quality);
    // Prefer exactly the requested height (or the closest below it), H.264 + AAC
    // for maximum player compatibility, merged into a single MP4.
    args.push(
      "-f",
      `bv*[height<=${h}]+ba/b[height<=${h}]/b`,
      "-S",
      `res:${h},vcodec:h264,acodec:aac`,
      "--merge-output-format",
      "mp4",
    );
  }
  args.push("--", job.url);
  return args;
}

function runningCount(): number {
  let n = 0;
  for (const j of jobs().values()) if (j.status === "queued" || j.status === "downloading" || j.status === "processing") n++;
  return n;
}

export async function startJob(url: string, title: string, quality: Quality): Promise<Job> {
  if (runningCount() >= MAX_RUNNING_JOBS) {
    throw new UserError("The server is busy with other downloads. Please try again in a minute.", 429);
  }
  const bin = await getYtDlp();
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const ffmpeg = getFfmpeg();

  const job: Job = {
    id: randomUUID(),
    url,
    title: sanitizeFilename(title),
    quality,
    status: "queued",
    progress: 0,
    speed: null,
    eta: null,
    error: null,
    file: null,
    filename: null,
    size: null,
    height: null,
    createdAt: Date.now(),
  };
  jobs().set(job.id, job);

  const child = spawn(bin, buildArgs(job, ffmpeg), { stdio: ["ignore", "pipe", "pipe"] });
  job.child = child;
  job.status = "downloading";

  let stage = 0;
  let errText = "";
  let buffer = "";

  const timer = setTimeout(() => {
    errText += "\nERROR: The download took too long and was cancelled.";
    child.kill("SIGKILL");
  }, JOB_TIMEOUT_MS);

  const handleLine = (line: string) => {
    if (line.startsWith("ERROR")) errText += `${line}\n`;
    if (/^\[download\] Destination:/.test(line)) {
      stage += 1;
      job.status = "downloading";
      return;
    }
    if (/^\[(Merger|ExtractAudio|VideoRemuxer|VideoConvertor|Fixup\w*)\]/.test(line)) {
      job.status = "processing";
      job.progress = Math.max(job.progress, 96);
      job.speed = null;
      job.eta = null;
      return;
    }
    const m = line.match(/^\[download\]\s+([\d.]+)%/);
    if (m) {
      const pct = parseFloat(m[1]);
      const base = stage <= 1 ? 0 : 90;
      const weight = stage <= 1 ? 0.9 : 0.06;
      job.progress = Math.max(job.progress, Math.min(95, base + pct * weight));
      const speed = line.match(/at\s+(\S+\/s)/);
      const eta = line.match(/ETA\s+(\S+)/);
      job.speed = speed ? speed[1] : job.speed;
      job.eta = eta ? eta[1] : job.eta;
    }
  };

  child.stdout.on("data", (d) => {
    buffer += d.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    lines.forEach(handleLine);
  });
  child.stderr.on("data", (d) => {
    const s = d.toString();
    s.split(/\r?\n/).forEach((l: string) => {
      if (l.startsWith("ERROR")) errText += `${l}\n`;
    });
  });
  child.on("error", (e) => {
    clearTimeout(timer);
    job.status = "error";
    job.error = `Could not start the downloader: ${e.message}`;
    scheduleCleanup(job);
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    job.child = undefined;
    if (buffer) handleLine(buffer);

    const files = fs
      .readdirSync(WORK_DIR)
      .filter((f) => f.startsWith(`${job.id}.`) && !/\.(part|ytdl|tmp)$/.test(f) && !/\.f\d+\./.test(f))
      .map((f) => ({ f, size: fs.statSync(path.join(WORK_DIR, f)).size }))
      .sort((a, b) => b.size - a.size);

    if (code === 0 && files.length > 0) {
      const best = files[0];
      const ext = path.extname(best.f);
      job.file = path.join(WORK_DIR, best.f);
      job.size = best.size;
      job.filename = `${job.title}${job.quality !== "audio" ? ` [${job.quality}p]` : ""}${ext}`;
      job.progress = 100;
      job.status = "done";
      job.speed = null;
      job.eta = null;
      void probeHeight(ffmpeg, job.file).then((h) => {
        job.height = h;
      });
    } else {
      job.status = "error";
      job.error = friendlyError(errText || "ERROR: The download failed.");
      // remove leftovers
      for (const f of fs.readdirSync(WORK_DIR)) {
        if (f.startsWith(`${job.id}.`)) fs.rm(path.join(WORK_DIR, f), { force: true }, () => {});
      }
    }
    scheduleCleanup(job);
  });

  return job;
}

/** Reads the real resolution of the finished file via ffmpeg's stream info. */
function probeHeight(ffmpeg: string | null, file: string): Promise<number | null> {
  if (!ffmpeg || /\.(mp3|m4a|opus|ogg|aac)$/i.test(file)) return Promise.resolve(null);
  return runQuick(ffmpeg, ["-hide_banner", "-i", file], 15000).then(({ out }) => {
    const m = out.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/);
    return m ? parseInt(m[2], 10) : null;
  });
}
