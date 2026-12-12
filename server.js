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

// ==========================================
// KickIQ Pro v4 - Analysis API
// ==========================================

const getResponse = data => data?.response || [];

function getForm(matches, teamId) {
  const played = matches.filter(m =>
    ["FT", "AET", "PEN"].includes(m.fixture?.status?.short) &&
    m.goals?.home != null &&
    m.goals?.away != null
  ).slice(0, 10);

  let wins = 0, draws = 0, losses = 0;
  let goalsFor = 0, goalsAgainst = 0;

  const results = played.map(m => {
    const isHome = m.teams.home.id === teamId;
    const gf = isHome ? m.goals.home : m.goals.away;
    const ga = isHome ? m.goals.away : m.goals.home;

    goalsFor += gf;
    goalsAgainst += ga;

    if (gf > ga) { wins++; return "W"; }
    if (gf === ga) { draws++; return "D"; }
    losses++;
    return "L";
  });

  return {
    played: played.length,
    wins, draws, losses,
    goalsFor, goalsAgainst,
    results
  };
}

function poisson(lambda, k) {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

function createModel(homeForm, awayForm, h2h) {
  const avg = arr => arr.played
    ? arr.goalsFor / arr.played
    : 1.2;

  const homeScored = avg(homeForm);
  const awayScored = avg(awayForm);

  const homeConceded = homeForm.played
    ? homeForm.goalsAgainst / homeForm.played : 1.2;

  const awayConceded = awayForm.played
    ? awayForm.goalsAgainst / awayForm.played : 1.2;

  
const h2hWeight = h2h?.played
  ? Math.min(0.15, h2h.played * 0.015)
  : 0;

const h2hHomeAvg = h2h?.played
  ? h2h.homeGoals / h2h.played
  : 0;

const h2hAwayAvg = h2h?.played
  ? h2h.awayGoals / h2h.played
  : 0;

const homeBase = homeScored * 0.55 + awayConceded * 0.45;
const awayBase = awayScored * 0.55 + homeConceded * 0.45;

const lambdaHome = Math.max(0.2, Math.min(3.5,
  (homeBase * (1 - h2hWeight) +
   h2hHomeAvg * h2hWeight) * 1.10
));

const lambdaAway = Math.max(0.2, Math.min(3.5,
  awayBase * (1 - h2hWeight) +
  h2hAwayAvg * h2hWeight
));


  const scores = [];

  for (let h = 0; h <= 7; h++) {
    for (let a = 0; a <= 7; a++) {
      scores.push({
        home: h,
        away: a,
        probability:
          poisson(lambdaHome, h) *
          poisson(lambdaAway, a)
      });
    }
  }

  const total = scores.reduce((s, x) => s + x.probability, 0);

  for (const s of scores) s.probability /= total;

  const homeWin = scores
    .filter(s => s.home > s.away)
    .reduce((s, x) => s + x.probability, 0);

  const draw = scores
    .filter(s => s.home === s.away)
    .reduce((s, x) => s + x.probability, 0);

  const awayWin = scores
    .filter(s => s.home < s.away)
    .reduce((s, x) => s + x.probability, 0);

  const over25 = scores
    .filter(s => s.home + s.away > 2)
    .reduce((s, x) => s + x.probability, 0);

  const bttsYes = scores
    .filter(s => s.home > 0 && s.away > 0)
    .reduce((s, x) => s + x.probability, 0);

  return {
    homeWin, draw, awayWin,
    over25,
    under25: 1 - over25,
    bttsYes,
    bttsNo: 1 - bttsYes,
    lambdaHome,
    lambdaAway,
    method: "Poisson + Recent Form + Home Advantage",
    topScores: scores
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 10)
  };
}

// 1. Analyze match
app.get("/api/analyze", async (req, res) => {
  try {
    const id = Number(req.query.fixture);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid fixture ID" });
    }

    const fixtureData = await footballGet("/fixtures", { id });
    const fixture = getResponse(fixtureData)[0];

    if (!fixture) {
      return res.status(404).json({ error: "Fixture not found" });
    }

    const homeId = fixture.teams.home.id;
    const awayId = fixture.teams.away.id;
const season = Number(fixture.league.season);

const allowedSeasons = [2022, 2023, 2024];

if (!allowedSeasons.includes(season)) {
  return res.status(400).json({
    error: "Season not available for free plan",
    fixtureSeason: season,
    allowedSeasons,
    message: "Please select a fixture from 2022-2024"
  });
}
    

const matchDate = new Date(fixture.fixture.date);
const toDate = matchDate.toISOString().slice(0, 10);

const startDate = new Date(matchDate);
startDate.setDate(startDate.getDate() - 365);
const fromDate = startDate.toISOString().slice(0, 10);

      
const [homeData, awayData, h2hData] =
  await Promise.all([
    footballGet("/fixtures", {
      team: homeId,
      season: season,
      from: fromDate,
      to: toDate,
      status: "FT"
    }),
    footballGet("/fixtures", {
      team: awayId,
      season: season,
      from: fromDate,
      to: toDate,
      status: "FT"
    }),
    footballGet("/fixtures/headtohead", {
      h2h: `${homeId}-${awayId}`,
      season: season,
      from: fromDate,
      to: toDate
    })
  ]);

      


const sortLatest = matches =>
  [...matches].sort((a, b) =>
    new Date(b.fixture.date) - new Date(a.fixture.date)
  );

const homeForm = getForm(
  sortLatest(getResponse(homeData)),
  homeId
);

const awayForm = getForm(
  sortLatest(getResponse(awayData)),
  awayId
);

const h2hMatches = sortLatest(getResponse(h2hData))
  .filter(m =>
    m.goals?.home != null &&
    m.goals?.away != null
  )
  .slice(0, 10);

    let homeWins = 0, awayWins = 0, draws = 0;
    let homeGoals = 0, awayGoals = 0;

    for (const m of h2hMatches) {
      const isHome = m.teams.home.id === homeId;
      const hg = isHome ? m.goals.home : m.goals.away;
      const ag = isHome ? m.goals.away : m.goals.home;

      homeGoals += hg;
      awayGoals += ag;

      if (hg > ag) homeWins++;
      else if (hg < ag) awayWins++;
      else draws++;
    }

    const h2h = {
      played: h2hMatches.length,
      homeWins, awayWins, draws,
      homeGoals, awayGoals
    };

    const model = createModel(homeForm, awayForm, h2h);

    const quality = Math.round(
      (homeForm.played / 10 * 35) +
      (awayForm.played / 10 * 35) +
      (h2h.played / 10 * 30)
    );

    res.json({
      fixture,
      homeForm,
      awayForm,
      h2h,
      model,
      dataQuality: { score: quality },
      injuries: [],
      lineups: [],
      statistics: []
    });

  } catch (e) {
    res.status(e.status || 500).json({
      error: e.message,
      details: e.details || undefined
    });
  }
});

// 2. Get finished fixture result
app.get("/api/fixture", async (req, res) => {
  try {
    const id = Number(req.query.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid fixture ID" });
    }

    const data = await footballGet("/fixtures", { id });
    const fixture = getResponse(data)[0];

    if (!fixture) {
      return res.status(404).json({ error: "Fixture not found" });
    }

    res.json({ fixture });

  } catch (e) {
    res.status(e.status || 500).json({
      error: e.message
    });
  }
});

// 3. Rank fixtures by available match information
app.get("/api/rank", async (req, res) => {
  try {
    const { date } = req.query;

    if (!date) {
      return res.status(400).json({ error: "Date is required" });
    }

    const data = await footballGet("/fixtures", { date });
    const matches = getResponse(data);

    const ranked = matches.map(f => {
      const hasTeams = Boolean(
        f.teams?.home?.id && f.teams?.away?.id
      );
      const hasLeague = Boolean(f.league?.id);
      const hasDate = Boolean(f.fixture?.date);

      const score =
        40 +
        (hasTeams ? 30 : 0) +
        (hasLeague ? 20 : 0) +
        (hasDate ? 10 : 0);

      return {
        fixtureId: f.fixture.id,
        home: f.teams.home.name,
        away: f.teams.away.name,
        league: f.league.name,
        score,
        samples: {
          home: 0,
          away: 0,
          h2h: 0
        }
      };
    });

    ranked.sort((a, b) => b.score - a.score);

    res.json({
      date,
      total: ranked.length,
      ranked: ranked.slice(0, 30)
    });

  } catch (e) {
    res.status(e.status || 500).json({
      error: e.message,
      details: e.details || undefined
    });
  }
});

// Return JSON instead of an HTML 404 page
app.use((req, res) => {
  res.status(404).json({
    error: "API endpoint not found",
    path: req.path
  });
});

app.use((e, _req, res, _next) => res.status(500).json({ error: e.message || "Internal server error" }));
const port = process.env.PORT || 10000;
app.listen(port, "0.0.0.0", () => console.log(`thepfootball-api listening on ${port}`));
