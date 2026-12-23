import { getJob, publicJob } from "@/lib/ytdlp";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const job = getJob(id);
  if (!job) return Response.json({ error: "Download not found or expired." }, { status: 404 });
  return Response.json(publicJob(job));
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const job = getJob(id);
  if (!job) return Response.json({ ok: true });
  job.child?.kill("SIGKILL");
  return Response.json({ ok: true });
}
