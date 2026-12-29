import { z } from "zod";
import { HttpError } from "../middleware/error.js";

const Medicine = z.object({
  medicine: z.string().min(1),
  dose: z.string().default(""),
  frequency: z.string().default(""),
  timing: z.string().default(""),
  durationDays: z.coerce.number().int().min(0).max(365).default(0),
});

export const ClinicalNote = z.object({
  subjective: z.string().default(""),
  objective: z.string().default(""),
  assessment: z.string().default(""),
  diagnosis: z.string().default(""),
  plan: z.string().default(""),
  medicines: z.array(Medicine).default([]),
  labTests: z.array(z.string().min(1)).default([]),
  followUpDays: z.coerce.number().int().min(1).max(365).nullable().default(null),
  patientSummary: z.string().default(""),
});
export type ClinicalNote = z.infer<typeof ClinicalNote>;

const SYSTEM = (language: string) => `You are a clinical documentation assistant in an Indian hospital OPD.
The doctor dictated the consultation; you get the speech-to-text transcript, which may contain recognition errors.
Return ONLY a JSON object with these keys:
- subjective: patient's complaints and history, as the doctor described them
- objective: examination findings and vitals stated by the doctor
- assessment: the doctor's clinical reasoning
- diagnosis: short diagnosis
- plan: treatment plan and advice
- medicines: array of {medicine, dose, frequency, timing, durationDays}. frequency uses Indian OPD notation
  morning-afternoon-night, e.g. "1-0-1" for twice daily, "0-0-1" at night, "SOS" if as needed.
  timing is e.g. "after food". durationDays is a whole number of days.
- labTests: array of test names the doctor ordered
- followUpDays: days until the revisit the doctor asked for, or null
- patientSummary: a short note for the patient in plain ${language}, second person, simple words:
  what they have, how to take each medicine, tests to get done, when to come back.
Rules: use ONLY what the transcript says. If something is not mentioned, use "" or [] or null.
Never add a medicine, dose or test the doctor did not say.`;

/** Words of a name that should appear in the transcript if the doctor really said it. */
const keyWord = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .find((w) => w.length >= 4) ?? s.toLowerCase().trim();

/**
 * Guard against the model inventing orders: any medicine or test whose name the
 * transcript never mentions is flagged for the doctor before signing.
 */
export function unsupportedItems(note: ClinicalNote, transcript: string): string[] {
  const t = transcript.toLowerCase();
  return [...note.medicines.map((m) => m.medicine), ...note.labTests].filter((name) => !t.includes(keyWord(name)));
}

/**
 * One JSON-mode completion from Llama 3.3 70B on Groq. With DPDP_GATEWAY_URL set, the call goes through the
 * DPDP gateway, which hides phone, Aadhaar, PAN, UPI and account numbers and keeps the record of the call.
 */
async function llmJson(system: string, user: string, patientId: number, purpose: string): Promise<unknown> {
  const gateway = process.env.DPDP_GATEWAY_URL?.replace(/\/$/, "");
  const key = gateway ? process.env.DPDP_GATEWAY_KEY : process.env.GROQ_API_KEY;
  if (!key) throw new HttpError(503, `AI scribe is not configured (${gateway ? "DPDP_GATEWAY_KEY" : "GROQ_API_KEY"} missing).`);
  const res = await fetch(`${gateway || "https://api.groq.com/openai/v1"}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(gateway && { "x-dpdp-subject": `patient-${patientId}`, "x-dpdp-purpose": purpose }),
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    if (gateway && res.status === 403) throw new HttpError(403, "This patient's data is being deleted, so the AI scribe is off for them.");
    console.error(gateway ? "gateway" : "groq", res.status, await res.text().catch(() => ""));
    throw new HttpError(502, "AI scribe is busy. Try again in a moment.");
  }
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  try {
    return JSON.parse(data.choices[0].message.content);
  } catch {
    throw new HttpError(502, "AI scribe returned an unreadable note. Try again.");
  }
}

export async function draftNote(transcript: string, language: "English" | "Hindi", patientId: number): Promise<{ note: ClinicalNote; flags: string[] }> {
  const note = ClinicalNote.parse(await llmJson(SYSTEM(language), `Transcript:\n"""${transcript}"""`, patientId, "scribe"));
  return { note, flags: unsupportedItems(note, transcript) };
}

// Discharge summary -----------------------------------------------------------

export const DischargeSummary = z.object({
  diagnosis: z.string().default(""),
  presentingComplaints: z.string().default(""),
  hospitalCourse: z.string().default(""),
  investigations: z.string().default(""),
  conditionAtDischarge: z.string().default(""),
  medicines: z.array(Medicine).default([]),
  advice: z.string().default(""),
  followUpDays: z.coerce.number().int().min(1).max(365).nullable().default(null),
});
export type DischargeSummary = z.infer<typeof DischargeSummary>;

const DISCHARGE_SYSTEM = `You write discharge summaries for an Indian hospital.
You get the admission reason and the doctor's dated progress notes for one in-patient stay.
Return ONLY a JSON object with these keys:
- diagnosis: final diagnosis
- presentingComplaints: why the patient was admitted
- hospitalCourse: what happened day by day, treatment given and response, in a short paragraph
- investigations: tests done and key results mentioned in the notes
- conditionAtDischarge: the patient's state when leaving
- medicines: discharge medicines as array of {medicine, dose, frequency, timing, durationDays};
  frequency uses Indian notation morning-afternoon-night, e.g. "1-0-1", or "SOS"
- advice: diet, activity, warning signs to return
- followUpDays: days until the review visit, or null
Rules: use ONLY what the notes say. If something is not mentioned, use "" or [] or null.
Never invent a medicine, dose, test or result.`;

export async function draftDischarge(reason: string, notes: { at: string; text: string }[], patientId: number) {
  const text = `Admitted for: ${reason}\n\nProgress notes:\n${notes.map((n) => `[${n.at}] ${n.text}`).join("\n")}`;
  const summary = DischargeSummary.parse(await llmJson(DISCHARGE_SYSTEM, `"""${text}"""`, patientId, "discharge summary"));
  // Same guard as the OPD scribe: discharge medicines must appear in the notes.
  const flags = unsupportedItems({ ...ClinicalNote.parse({}), medicines: summary.medicines }, text);
  return { summary, flags };
}
