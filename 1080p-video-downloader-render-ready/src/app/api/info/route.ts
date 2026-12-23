import { UserError, getInfo, validateUrl } from "@/lib/ytdlp";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { url?: unknown };
    const url = await validateUrl(body.url);
    const info = await getInfo(url);
    return Response.json({ url, info });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: e instanceof Error ? e.message : "Unexpected error." }, { status: 500 });
  }
}
