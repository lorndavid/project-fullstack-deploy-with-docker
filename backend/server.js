const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");

const requiredEnvironment = ["PGHOST", "PGDATABASE", "PGUSER", "PGPASSWORD", "JWT_SECRET"];
for (const key of requiredEnvironment) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters long");
}

const app = express();
const pool = new Pool();
const port = Number(process.env.PORT) || 3000;

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "20kb" }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

function isEmail(value) {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function issueToken(user) {
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: "1d" });
}

function requireAuth(req, res, next) {
  const authorization = req.get("authorization");
  if (!authorization || !authorization.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Please sign in to continue." });
  }

  try {
    const payload = jwt.verify(authorization.slice(7), process.env.JWT_SECRET);
    req.userId = payload.sub;
    return next();
  } catch {
    return res.status(401).json({ error: "Your session has expired. Please sign in again." });
  }
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/auth/signup", authLimiter, async (req, res, next) => {
  const { name, email, password } = req.body || {};
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 80) {
    return res.status(400).json({ error: "Name must be between 1 and 80 characters." });
  }
  if (!isEmail(email)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "Password must be between 8 and 72 characters." });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, LOWER($2), $3)
       RETURNING id, name, email`,
      [name.trim(), email.trim(), passwordHash],
    );
    const user = result.rows[0];
    return res.status(201).json({ token: issueToken(user), user });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "An account with that email already exists." });
    }
    return next(error);
  }
});

app.post("/api/auth/signin", authLimiter, async (req, res, next) => {
  const { email, password } = req.body || {};
  if (!isEmail(email) || typeof password !== "string") {
    return res.status(400).json({ error: "Enter your email and password." });
  }

  try {
    const result = await pool.query(
      "SELECT id, name, email, password_hash FROM users WHERE LOWER(email) = LOWER($1)",
      [email.trim()],
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    return res.json({
      token: issueToken(user),
      user: { id: user.id, name: user.name, email: user.email },
    });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/notes", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, title, content, created_at, updated_at
       FROM notes WHERE user_id = $1 ORDER BY updated_at DESC`,
      [req.userId],
    );
    return res.json({ notes: result.rows });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/notes", requireAuth, async (req, res, next) => {
  const { title, content = "" } = req.body || {};
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 160) {
    return res.status(400).json({ error: "Title must be between 1 and 160 characters." });
  }
  if (typeof content !== "string" || content.length > 10000) {
    return res.status(400).json({ error: "Note content must be 10,000 characters or fewer." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO notes (user_id, title, content)
       VALUES ($1, $2, $3)
       RETURNING id, title, content, created_at, updated_at`,
      [req.userId, title.trim(), content.trim()],
    );
    return res.status(201).json({ note: result.rows[0] });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/notes/:id", requireAuth, async (req, res, next) => {
  const { title, content } = req.body || {};
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 160) {
    return res.status(400).json({ error: "Title must be between 1 and 160 characters." });
  }
  if (typeof content !== "string" || content.length > 10000) {
    return res.status(400).json({ error: "Note content must be 10,000 characters or fewer." });
  }

  try {
    const result = await pool.query(
      `UPDATE notes SET title = $1, content = $2, updated_at = NOW()
       WHERE id = $3 AND user_id = $4
       RETURNING id, title, content, created_at, updated_at`,
      [title.trim(), content.trim(), req.params.id, req.userId],
    );
    if (!result.rowCount) {
      return res.status(404).json({ error: "Note not found." });
    }
    return res.json({ note: result.rows[0] });
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/notes/:id", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      "DELETE FROM notes WHERE id = $1 AND user_id = $2",
      [req.params.id, req.userId],
    );
    if (!result.rowCount) {
      return res.status(404).json({ error: "Note not found." });
    }
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  return res.status(500).json({ error: "Something went wrong. Please try again." });
});

async function start() {
  await pool.query("SELECT 1");
  app.listen(port, "0.0.0.0", () => {
    console.log(`Notes API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error("Could not start the Notes API:", error);
  process.exit(1);
});
