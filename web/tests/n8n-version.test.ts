import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appelerAgent } from "@/lib/agent/n8n";

// Réponse type de l'ancien workflow (avant la v3) : un type travaux inconnu est confié à l'agent devis urgence.
const reponse = (type_demande: string) =>
  new Response(JSON.stringify({ success: true, reference: "DEM-1", type_demande, resultat: { agent: type_demande }, actions: {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("version du workflow n8n", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.example/webhook/test");
    vi.stubEnv("N8N_WEBHOOK_SECRET", "secret-de-test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("refuse la réponse d'un agent urgence à une demande travaux (ancien workflow)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reponse("devis")));
    const r = await appelerAgent({ message: "pose de salle de bain", type_demande: "qualification_projet", artisan_id: "ART-X" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/AgentMultiUrgence-v3/);
  });

  it("accepte la réponse du bon agent (workflow v3)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reponse("qualification_projet")));
    const r = await appelerAgent({ message: "pose de salle de bain", type_demande: "qualification_projet", artisan_id: "ART-X" });
    expect(r.ok).toBe(true);
  });

  it("ne change rien pour les types urgence", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reponse("prise_en_charge")));
    const r = await appelerAgent({ message: "porte claquée", type_demande: "devis", artisan_id: "ART-X" });
    expect(r.ok).toBe(true);
  });
});
