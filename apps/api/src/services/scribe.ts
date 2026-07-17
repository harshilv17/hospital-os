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

export async function draftNote(transcript: string, language: "English" | "Hindi"): Promise<{ note: ClinicalNote; flags: string[] }> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new HttpError(503, "AI scribe is not configured (GROQ_API_KEY missing).");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM(language) },
        { role: "user", content: `Transcript:\n"""${transcript}"""` },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    console.error("groq", res.status, await res.text().catch(() => ""));
    throw new HttpError(502, "AI scribe is busy. Try again in a moment.");
  }
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(data.choices[0].message.content);
  } catch {
    throw new HttpError(502, "AI scribe returned an unreadable note. Try again.");
  }
  const note = ClinicalNote.parse(parsed);
  return { note, flags: unsupportedItems(note, transcript) };
}
