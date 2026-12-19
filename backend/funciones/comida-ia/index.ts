// Función "comida-ia" de Supabase (Edge Function).
// Estima calorías y macros de: un texto, la foto de un plato, o la foto de una etiqueta.
// La clave de la API de Claude vive acá (secreto ANTHROPIC_API_KEY), nunca en el celular.
import { withSupabase } from "npm:@supabase/server@1.10.0";
import Anthropic from "npm:@anthropic-ai/sdk@1.22.0";

const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });
const MAX_IMG = 4_500_000; // caracteres de base64 (~3,3 MB)

const ITEM = {
  type: "object",
  additionalProperties: false,
  required: ["nombre", "gramos", "kcal", "prot", "carb", "grasa"],
  properties: {
    nombre: { type: "string" },
    gramos: { type: "number" },
    kcal: { type: "number" },
    prot: { type: "number" },
    carb: { type: "number" },
    grasa: { type: "number" },
  },
};
const PLATO = {
  type: "object",
  additionalProperties: false,
  required: ["items", "nota"],
  properties: { items: { type: "array", items: ITEM }, nota: { type: "string" } },
};
const ETIQUETA = {
  type: "object",
  additionalProperties: false,
  required: ["producto", "porcion_g", "kcal_100", "prot_100", "carb_100", "grasa_100", "nota"],
  properties: {
    producto: { type: "string" },
    porcion_g: { type: "number" },
    kcal_100: { type: "number" },
    prot_100: { type: "number" },
    carb_100: { type: "number" },
    grasa_100: { type: "number" },
    nota: { type: "string" },
  },
};

const BASE =
  "Sos nutricionista en Argentina. Usá porciones argentinas típicas cuando no se aclara la cantidad. " +
  "Si es comida de restaurante o casera, estimá de forma realista, no optimista (aceite, salsas y bebidas suman). " +
  "Respondé en español rioplatense, con nombres cortos.";

function prompt(modo: string, texto: string, perfil: string) {
  if (modo === "etiqueta") {
    return "Esta es la foto de la tabla nutricional o el envase de un producto. Leé los valores y pasalos a 100 g (o 100 ml). " +
      "Si la tabla da solo por porción, calculá los de 100 g con el tamaño de la porción. porcion_g es la porción que indica el envase (0 si no figura). " +
      "Si algo no se lee, estimalo y aclaralo en nota. En nota poné también cualquier advertencia del envase (sellos de exceso de azúcar, grasas, etc.)." +
      (texto ? `\nAclaración de la persona: """${texto}"""` : "");
  }
  if (modo === "foto") {
    return `Estimá lo que hay en esta foto de comida, alimento por alimento, con gramos aproximados, calorías, proteína, carbohidratos y grasa en gramos. ${perfil}` +
      " En nota, en una oración, decí qué supuestos hiciste (tamaño del plato, aceite, etc.). Si la foto no es comida, devolvé items vacío y explicalo en nota." +
      (texto ? `\nAclaración de la persona: """${texto}"""` : "");
  }
  return `Estimá lo que comió esta persona, separando cada alimento o bebida, con gramos aproximados, calorías, proteína, carbohidratos y grasa en gramos. ${perfil}` +
    ` En nota, en una oración, decí qué supuestos hiciste.\nTexto: """${texto}"""`;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return json({ error: "Usá POST" }, 405);
    const uid = ctx.userClaims!.id;

    let body: { modo?: string; texto?: string; imagen?: string; mime?: string };
    try { body = await req.json(); } catch { return json({ error: "Pedido inválido" }, 400); }
    const modo = ["texto", "foto", "etiqueta"].includes(body.modo ?? "") ? body.modo! : "texto";
    const texto = String(body.texto ?? "").slice(0, 1500);
    const mime = ["image/jpeg", "image/png", "image/webp"].includes(body.mime ?? "") ? body.mime! : "image/jpeg";
    if (modo === "texto" && !texto.trim()) return json({ error: "Falta el texto" }, 400);
    if (modo !== "texto" && (!body.imagen || body.imagen.length > MAX_IMG)) return json({ error: "Falta la foto o es muy grande" }, 400);

    // Tope diario por usuario (lo fija perfiles.ia_por_dia).
    const { data: perfil } = await ctx.supabaseAdmin.from("perfiles").select("ia_por_dia").eq("id", uid).maybeSingle();
    const tope = perfil?.ia_por_dia ?? 30;
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await ctx.supabaseAdmin.from("uso_ia").select("id", { count: "exact", head: true })
      .eq("user_id", uid).gte("creado", desde);
    if ((count ?? 0) >= tope) return json({ error: `Llegaste al tope de ${tope} consultas de IA en 24 horas.` }, 429);

    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (modo !== "texto") content.push({ type: "image", source: { type: "base64", media_type: mime as "image/jpeg", data: body.imagen! } });
    content.push({ type: "text", text: prompt(modo, texto, "Persona adulta.") });

    try {
      const r = await anthropic.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: BASE,
        output_config: { effort: "low", format: { type: "json_schema", schema: modo === "etiqueta" ? ETIQUETA : PLATO } },
        messages: [{ role: "user", content }],
      });
      if (r.stop_reason === "refusal") return json({ error: "La IA no pudo analizar esto." }, 422);
      const txt = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      const out = JSON.parse(txt);
      await ctx.supabaseAdmin.from("uso_ia").insert({ user_id: uid, tipo: modo });
      return json({ modo, ...out, restantes: Math.max(0, tope - (count ?? 0) - 1) });
    } catch (e) {
      const st = e instanceof Anthropic.APIError ? e.status : 0;
      console.error("comida-ia", st, e instanceof Error ? e.message : e);
      if (st === 429 || st === 529) return json({ error: "La IA está saturada, probá en un rato." }, 503);
      if (st === 401) return json({ error: "La clave de la API de Claude del servidor no es válida." }, 500);
      return json({ error: "No se pudo analizar. Probá de nuevo." }, 500);
    }
  }),
};
