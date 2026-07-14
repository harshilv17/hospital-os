import { Router } from "express";
import { auth } from "../middleware/auth.js";
import { HOSPITAL } from "../config.js";
import { buildReminders, toICS, type VisitForReminders } from "../services/reminders.js";
import { nowIST } from "../services/time.js";
import { visitsOf } from "./clinical.js";

export const patientRoutes = Router();

patientRoutes.get("/me/records", auth("patient"), async (req, res) => {
  const visits = await visitsOf(req.user!.id);
  // The raw dictation is for clinicians; patients get the note and the plain-language summary.
  res.json(visits.map(({ transcript, ...v }) => v));
});

async function remindersOf(patientId: number) {
  const visits = (await visitsOf(patientId)) as unknown as VisitForReminders[];
  const today = nowIST().day;
  // Only what is still ahead: running courses and upcoming revisits.
  return buildReminders(visits).filter((r) => r.end >= today);
}

patientRoutes.get("/me/reminders", auth("patient"), async (req, res) => {
  res.json(await remindersOf(req.user!.id));
});

patientRoutes.get("/me/reminders.ics", auth("patient"), async (req, res) => {
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="hms-reminders.ics"');
  res.send(toICS(await remindersOf(req.user!.id), HOSPITAL));
});
