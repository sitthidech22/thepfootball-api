import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));

const allowedOrigin = process.env.FRONTEND_ORIGIN;
app.use(cors({
  origin(origin, callback) {
    if (!origin || !allowedOrigin || origin === allowedOrigin) return callback(null, true);
    return callback(new Error("Origin not allowed"));
  }
}));

app.use("/api", rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));

const API_KEY = process.env.API_FOOTBALL_KEY;
const API_BASE = "https://v3.football.api-sports.io";

async function footballGet(path, params = {}) {
  if (!API_KEY) {
    const error = new Error("Server is missing API_FOOTBALL_KEY");
    error.status = 503;
    throw error;
  }
  const url = new URL(`${API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  const response = await fetch(url, { headers: { "x-apisports-key": API_KEY } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.message || `Football API returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  if (data.errors && Object.keys(data.errors).length) {
    const error = new Error("Football API reported an error");
    error.details = data.errors;
    error.status = 502;
    throw error;
  }
  return data;
}

app.get("/", (_req, res) => res.json({ name: "thepfootball-api", status: "ok", message: "เทพฟุตบอล API Proxy พร้อมใช้งาน" }));
app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "thepfootball-api", keyConfigured: Boolean(API_KEY) }));

app.get("/api/fixtures", async (req, res) => {
  try {
    const { date, league, season, team, last, next, status } = req.query;
    if (!date && !league && !team && !last && !next) return res.status(400).json({ error: "กรุณาระบุ date, league, team, last หรือ next อย่างน้อยหนึ่งค่า" });
    res.json(await footballGet("/fixtures", { date, league, season, team, last, next, status }));
  } catch (e) { res.status(e.status || 500).json({ error: e.message, details: e.details || undefined }); }
});

app.get("/api/standings", async (req, res) => {
  try {
    const { league, season } = req.query;
    if (!league || !season) return res.status(400).json({ error: "ต้องระบุ league และ season" });
    res.json(await footballGet("/standings", { league, season }));
  } catch (e) { res.status(e.status || 500).json({ error: e.message, details: e.details || undefined }); }
});

app.get("/api/teams/statistics", async (req, res) => {
  try {
    const { league, season, team } = req.query;
    if (!league || !season || !team) return res.status(400).json({ error: "ต้องระบุ league, season และ team" });
    res.json(await footballGet("/teams/statistics", { league, season, team }));
  } catch (e) { res.status(e.status || 500).json({ error: e.message, details: e.details || undefined }); }
});

app.get("/api/odds", async (req, res) => {
  try {
    const { fixture, league, season, date, bookmaker, bet } = req.query;
    if (!fixture && !(league && season && date)) return res.status(400).json({ error: "ต้องระบุ fixture หรือ league + season + date" });
    res.json(await footballGet("/odds", { fixture, league, season, date, bookmaker, bet }));
  } catch (e) { res.status(e.status || 500).json({ error: e.message, details: e.details || undefined }); }
});

app.use((e, _req, res, _next) => res.status(500).json({ error: e.message || "Internal server error" }));
const port = process.env.PORT || 10000;
app.listen(port, "0.0.0.0", () => console.log(`thepfootball-api listening on ${port}`));
