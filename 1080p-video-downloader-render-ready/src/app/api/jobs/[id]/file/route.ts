import fs from "node:fs";
import { Readable } from "node:stream";
import { getJob } from "@/lib/ytdlp";

export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".opus": "audio/ogg",
};

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const job = getJob(id);
  if (!job || job.status !== "done" || !job.file || !job.filename || !fs.existsSync(job.file)) {
    return Response.json({ error: "File not found or expired. Please download it again." }, { status: 404 });
  }

  const stat = fs.statSync(job.file);
  const ext = job.file.slice(job.file.lastIndexOf(".")).toLowerCase();
  const asciiName = job.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const stream = Readable.toWeb(fs.createReadStream(job.file)) as ReadableStream;

  return new Response(stream, {
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(job.filename)}`,
      "Cache-Control": "no-store",
    },
  });
}
