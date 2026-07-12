import cors from "cors";
import express from "express";
import helmet from "helmet";
import { HOSPITAL } from "./config.js";
import { setupDatabase } from "./db/setup.js";
import { errorHandler } from "./middleware/error.js";
import { authRoutes } from "./routes/auth.js";
import { clinicalRoutes } from "./routes/clinical.js";
import { opdRoutes } from "./routes/opd.js";
import { patientRoutes } from "./routes/patient.js";
import { paymentRoutes } from "./routes/payments.js";

const app = express();
// Render puts one proxy in front of the app; needed so rate limits see the real client IP.
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN ?? "http://localhost:3000").split(",") }));
app.use(express.json({ limit: "8mb" })); // lab reports arrive as base64 (5 MB file ≈ 6.7 MB)

app.get("/health", (_req, res) => res.json({ ok: true, hospital: HOSPITAL }));
app.use("/auth", authRoutes);
app.use(opdRoutes);
app.use(clinicalRoutes);
app.use(patientRoutes);
app.use(paymentRoutes);
app.use(errorHandler);

// Schema is idempotent, so applying it on boot replaces a separate migrate step (Render free has none).
await setupDatabase();
const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`HMS API on :${port}`));
