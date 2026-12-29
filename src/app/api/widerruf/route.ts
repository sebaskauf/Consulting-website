import { eingangText, kennung, pruefe } from "@/lib/widerruf";

// Nimmt die bestätigte Widerrufserklärung an und gibt sie an den n8n-Workflow weiter,
// der die Mails an support@skaile.de und an den Absender verschickt.
// Erfolg meldet die Route nur, wenn n8n beide Mails verschickt hat.
// Bewusst keine Namen, Adressen oder Inhalte in den Logs.

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BYTES = 4096;
const FENSTER_MS = 10 * 60 * 1000;
const MAX_JE_FENSTER = 10;

type Code = "ungueltig" | "zu_viele" | "nicht_verfuegbar" | "bestaetigung_fehlt";

const antwort = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const absage = (status: number, code: Code) => antwort(status, { ok: false, code });

// Erste Bremse je Serverinstanz. Die dauerhafte Begrenzung pro IP und Zieladresse liegt im Workflow.
const zugriffe = new Map<string, number[]>();
function zuViele(schluessel: string): boolean {
  const jetzt = Date.now();
  for (const [k, zeiten] of zugriffe) {
    if (jetzt - zeiten[zeiten.length - 1] > FENSTER_MS) zugriffe.delete(k);
  }
  const zeiten = (zugriffe.get(schluessel) ?? []).filter((t) => jetzt - t < FENSTER_MS);
  if (zeiten.length >= MAX_JE_FENSTER) return true;
  zugriffe.set(schluessel, [...zeiten, jetzt]);
  return false;
}

async function leseJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BYTES) return null;
  try {
    const daten: unknown = JSON.parse(text);
    return typeof daten === "object" && daten !== null && !Array.isArray(daten) ? (daten as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const eingang = new Date();
  const url = process.env.WIDERRUF_WEBHOOK_URL;
  const geheimnis = process.env.WIDERRUF_WEBHOOK_SECRET;
  if (!url || !geheimnis) {
    console.error("widerruf: WIDERRUF_WEBHOOK_URL oder WIDERRUF_WEBHOOK_SECRET fehlt");
    return absage(503, "nicht_verfuegbar");
  }

  const eingabe = await leseJson(request);
  // Honeypot: gefüllt heißt Bot. Kein vorgetäuschter Erfolg, falls doch ein Mensch dahintersteckt.
  if (!eingabe || eingabe.website) return absage(400, "ungueltig");

  // skaile.de läuft über Cloudflare: cf-connecting-ip ist der Besucher, x-real-ip der Cloudflare-Knoten.
  // Bei direktem Aufruf der vercel.app-Adresse ist cf-connecting-ip fälschbar, darum zählt der Workflow beide.
  const verbindung = request.headers.get("x-real-ip") ?? "unbekannt";
  const besucher = request.headers.get("cf-connecting-ip") ?? verbindung;
  if (zuViele(kennung(geheimnis, "ip", besucher))) return absage(429, "zu_viele");

  const ergebnis = pruefe(eingabe);
  if ("fehler" in ergebnis) return antwort(400, { ok: false, code: "ungueltig", fehler: ergebnis.fehler });
  const { erklaerung } = ergebnis;
  const zeit = eingangText(eingang);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Widerruf-Geheimnis": geheimnis },
      body: JSON.stringify({
        ...erklaerung,
        eingang: zeit,
        schluessel: {
          besucher: kennung(geheimnis, "ip", besucher),
          verbindung: kennung(geheimnis, "ip", verbindung),
          email: kennung(geheimnis, "email", erklaerung.email),
        },
        test: process.env.WIDERRUF_TEST === "1" && process.env.VERCEL_ENV !== "production",
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const daten = (await res.json().catch(() => null)) as { ok?: unknown; code?: unknown } | null;
    if (res.ok && daten?.ok === true) return antwort(200, { ok: true, eingang: zeit });
    if (daten?.code === "zu_viele") return absage(429, "zu_viele");
    console.error("widerruf: Versand fehlgeschlagen, Status", res.status);
    return absage(502, daten?.code === "bestaetigung_fehlt" ? "bestaetigung_fehlt" : "nicht_verfuegbar");
  } catch (e) {
    console.error("widerruf: Workflow nicht erreichbar,", e instanceof Error ? e.name : "unbekannt");
    return absage(502, "nicht_verfuegbar");
  }
}
