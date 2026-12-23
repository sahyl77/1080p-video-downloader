import { QUALITIES, UserError, publicJob, startJob, validateUrl, type Quality } from "@/lib/ytdlp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { url?: unknown; title?: unknown; quality?: unknown };
    const url = await validateUrl(body.url);
    const quality = (QUALITIES as string[]).includes(String(body.quality)) ? (String(body.quality) as Quality) : "1080";
    const title = typeof body.title === "string" ? body.title : "video";
    const job = await startJob(url, title, quality);
    return Response.json(publicJob(job), { status: 201 });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: e instanceof Error ? e.message : "Unexpected error." }, { status: 500 });
  }
}
