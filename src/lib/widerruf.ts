import { createHmac } from "node:crypto";
import { domainToASCII } from "node:url";

// Prüfung und Aufbereitung der Widerrufserklärung nach § 356a BGB.
// Pflicht sind nur Name, Vertrag und E-Mail. Nach einem Grund wird nie gefragt.

export const VERTRAEGE = {
  jahresplan: "Skaile Academy, Jahresplan (Einmalkauf oder Raten)",
  monatsabo: "Skaile Academy, Monatsabo",
  programm: "Programm auf lms.skaile.de",
  sonstiges: "Sonstiges",
} as const;

export type VertragKey = keyof typeof VERTRAEGE;
export type Feld = "name" | "vertrag" | "angabe" | "email";
export type Fehler = Partial<Record<Feld, string>>;

export interface Erklaerung {
  name: string;
  vertrag: string;
  angabe: string;
  email: string;
}

const MAX = { name: 100, angabe: 80, email: 254 } as const;

/** Entfernt Steuerzeichen und Zeilenumbrüche, damit nichts in Mail-Kopfzeilen oder neue Zeilen rutscht. */
function einzeilig(wert: unknown): string {
  if (typeof wert !== "string") return "";
  return wert.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();
}

const enthaeltLinkOderHtml = (text: string) => /[<>]|:\/\/|www\./i.test(text);

function pruefeEmail(roh: string): string | null {
  const at = roh.lastIndexOf("@");
  if (at < 1 || roh.length > MAX.email) return null;
  const lokal = roh.slice(0, at);
  const domain = domainToASCII(roh.slice(at + 1)).toLowerCase();
  const lokalOk = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(lokal) && lokal.length <= 64;
  const domainOk = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(domain);
  return lokalOk && domainOk ? `${lokal}@${domain}` : null;
}

const istVertrag = (key: unknown): key is VertragKey => typeof key === "string" && Object.hasOwn(VERTRAEGE, key);

export function pruefe(eingabe: Record<string, unknown>): { fehler: Fehler } | { erklaerung: Erklaerung } {
  const fehler: Fehler = {};
  const name = einzeilig(eingabe.name);
  const angabe = einzeilig(eingabe.angabe);
  const email = pruefeEmail(einzeilig(eingabe.email));
  const vertrag = eingabe.vertrag;

  if (!name) fehler.name = "Bitte geben Sie Ihren Namen ein.";
  else if (name.length > MAX.name) fehler.name = `Bitte höchstens ${MAX.name} Zeichen.`;
  else if (enthaeltLinkOderHtml(name)) fehler.name = "Bitte nur den Namen eingeben, ohne Links.";

  if (angabe.length > MAX.angabe) fehler.angabe = `Bitte höchstens ${MAX.angabe} Zeichen.`;
  else if (enthaeltLinkOderHtml(angabe)) fehler.angabe = "Bitte nur Kaufdatum oder Bestellnummer eingeben, ohne Links.";

  if (!istVertrag(vertrag)) fehler.vertrag = "Bitte wählen Sie den Vertrag aus.";
  if (!email) fehler.email = "Bitte geben Sie eine gültige E-Mail-Adresse ein.";

  if (!istVertrag(vertrag) || !email || Object.keys(fehler).length > 0) return { fehler };
  return { erklaerung: { name, vertrag: VERTRAEGE[vertrag], angabe, email } };
}

export function eingangText(zeitpunkt: Date): string {
  const teil = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", ...o }).format(zeitpunkt);
  const datum = teil({ day: "numeric", month: "long", year: "numeric" });
  const uhrzeit = teil({ hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return `${datum}, ${uhrzeit} Uhr`;
}

/** Schlüssel für die Mengenbegrenzung. IP und Adresse verlassen die Route dafür nur als HMAC. */
export const kennung = (geheimnis: string, art: string, wert: string) =>
  createHmac("sha256", geheimnis).update(`${art}:${wert.toLowerCase()}`).digest("hex").slice(0, 32);
