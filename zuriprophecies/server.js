import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const app = express();
const root = dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: "16kb" }));

// --- Product-updates list (name + email), stored in Railway Postgres ---
let pool = null;
if (process.env.DATABASE_URL) {
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  pool
    .query(
      `CREATE TABLE IF NOT EXISTS subscribers (
         id SERIAL PRIMARY KEY,
         name TEXT NOT NULL,
         email TEXT NOT NULL UNIQUE,
         created_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`
    )
    .then(() => console.log("subscribers table ready"))
    .catch((err) => console.error("subscribers table error:", err.message));
} else {
  console.log("DATABASE_URL not set — subscribe endpoint disabled");
}

app.post("/api/subscribe", async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 120);
  const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 200);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: "Please enter your name and a valid email." });
  }
  if (!pool) {
    return res.status(503).json({ ok: false, error: "Signups are not open yet — please check back soon." });
  }
  try {
    await pool.query(
      `INSERT INTO subscribers (name, email) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name`,
      [name, email]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("subscribe error:", err.message);
    return res.status(500).json({ ok: false, error: "Something went wrong — please try again." });
  }
});

app.get("/healthz", (_req, res) => res.status(200).send("ok"));
app.use(express.static(root, { index: "index.html", maxAge: "1h" }));
app.get("*", (_req, res) => res.sendFile(join(root, "index.html")));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`zuriprophecies listening on ${port}`));
