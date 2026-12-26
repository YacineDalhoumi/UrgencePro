import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { genererPdf, nomPdf, type Document } from "@/lib/pdf";
import { origine } from "@/lib/api";

/** GET /api/devis/:id/pdf — PDF du devis (gérant). */
export async function GET(request: Request, ctx: RouteContext<"/api/devis/[id]/pdf">) {
  const user = await getCurrentUser();
  if (!user || user.role !== "gerant") return new Response("Accès refusé", { status: 403 });
  const { id } = await ctx.params;
  const db = await createAuthClient();
  const { data, error } = await db.rpc("devis_document", { p_devis_id: id });
  if (error || !data) return new Response("Devis introuvable", { status: 404 });
  const doc = data as Document;
  const pdf = await genererPdf(doc, origine(request));
  return new Response(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${nomPdf(doc)}"`, "cache-control": "no-store" } });
}
