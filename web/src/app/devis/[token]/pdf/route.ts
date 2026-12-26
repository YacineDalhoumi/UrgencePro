import { createAnonClient } from "@/lib/supabase/server";
import { jetonValide } from "@/lib/jeton";
import { genererPdf, nomPdf, type Document } from "@/lib/pdf";
import { origine } from "@/lib/api";

/** GET /devis/:jeton/pdf — PDF du devis pour le client (autorisé par son lien personnel). */
export async function GET(request: Request, ctx: RouteContext<"/devis/[token]/pdf">) {
  const { token } = await ctx.params;
  if (!jetonValide(token)) return new Response("Lien invalide", { status: 404 });
  const { data, error } = await createAnonClient().rpc("devis_document_public", { p_token: token });
  if (error || !data) return new Response("Lien invalide", { status: 404 });
  const doc = data as Document;
  const pdf = await genererPdf(doc, origine(request));
  return new Response(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${nomPdf(doc)}"`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
