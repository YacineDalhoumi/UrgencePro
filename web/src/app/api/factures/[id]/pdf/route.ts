import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { genererPdf, nomPdf, type Document } from "@/lib/pdf";
import { origine } from "@/lib/api";

/** GET /api/factures/:id/pdf — PDF d'une facture (gérant, ou technicien du chantier). */
export async function GET(request: Request, ctx: RouteContext<"/api/factures/[id]/pdf">) {
  const user = await getCurrentUser();
  if (!user?.role) return new Response("Accès refusé", { status: 403 });
  const { id } = await ctx.params;
  const db = await createAuthClient();
  const { data, error } = await db.rpc("facture_document", { p_facture_id: id });
  if (error || !data) return new Response("Facture introuvable", { status: 404 });
  const doc = data as Document;
  const pdf = await genererPdf(doc, origine(request));
  return new Response(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${nomPdf(doc)}"`, "cache-control": "no-store" } });
}
