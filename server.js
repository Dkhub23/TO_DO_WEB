const express = require('express');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');

const app      = express();
const PORT     = 3000;
const DATA_DIR = path.join(__dirname, 'data');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

app.use(express.json());
app.use(express.static(__dirname));

// ── File helpers ──────────────────────────────────────────

const USERS_FILE    = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

function readJSON(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { return fallback; }
}

function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

const readUsers    = ()         => readJSON(USERS_FILE, {});
const writeUsers   = (u)        => writeJSON(USERS_FILE, u);
const readSessions = ()         => readJSON(SESSIONS_FILE, {});
const writeSessions= (s)        => writeJSON(SESSIONS_FILE, s);

function hashPassword(p) {
  return crypto.createHash('sha256').update(p).digest('hex');
}

function tasksFile(username) {
  return path.join(DATA_DIR, `tasks_${username}.json`);
}

function readTasks(username) {
  return readJSON(tasksFile(username), []);
}

function writeTasks(username, tasks) {
  writeJSON(tasksFile(username), tasks);
}

// ── Session helpers (file-backed — survive restarts) ───────

const SESSION_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

function createSession(username) {
  const token    = crypto.randomBytes(32).toString('hex');
  const sessions = readSessions();

  // Clean up expired sessions while we're here
  const now = Date.now();
  for (const t in sessions) {
    if (now - sessions[t].created > SESSION_TTL) delete sessions[t];
  }

  sessions[token] = { username, created: now };
  writeSessions(sessions);
  return token;
}

function getSessionUser(req) {
  const auth  = req.headers.authorization || '';
  const token = auth.replace('Bearer ', '').trim();
  if (!token) return null;

  const sessions = readSessions();
  const session  = sessions[token];
  if (!session) return null;

  // Expired?
  if (Date.now() - session.created > SESSION_TTL) {
    delete sessions[token];
    writeSessions(sessions);
    return null;
  }

  return session.username;
}

function destroySession(req) {
  const auth  = req.headers.authorization || '';
  const token = auth.replace('Bearer ', '').trim();
  if (!token) return;
  const sessions = readSessions();
  delete sessions[token];
  writeSessions(sessions);
}

// ── Auth routes ───────────────────────────────────────────

app.post('/register', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password)
    return res.status(400).json({ error: 'Username and password are required.' });
  if (username.length < 3)
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  if (password.length < 4)
    return res.status(400).json({ error: 'Password must be at least 4 characters.' });

  const users = readUsers();
  if (users[username])
    return res.status(409).json({ error: 'Username already exists.' });

  users[username] = { passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
  writeUsers(users);

  const token = createSession(username);
  res.status(201).json({ message: 'Account created successfully.', token, username });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password)
    return res.status(400).json({ error: 'Username and password are required.' });

  const users = readUsers();
  const user  = users[username];

  if (!user || user.passwordHash !== hashPassword(password))
    return res.status(401).json({ error: 'Invalid username or password.' });

  const token = createSession(username);
  res.json({ message: 'Login successful.', token, username });
});

app.post('/logout', (req, res) => {
  destroySession(req);
  res.json({ message: 'Logged out.' });
});

// ── Task routes ───────────────────────────────────────────

app.get('/tasks', (req, res) => {
  const username = getSessionUser(req);
  if (!username) return res.status(401).json({ error: 'Unauthorized. Please log in again.' });
  res.json(readTasks(username));
});

app.post('/tasks', (req, res) => {
  const username = getSessionUser(req);
  if (!username) return res.status(401).json({ error: 'Unauthorized. Please log in again.' });

  const { name, deadline } = req.body;
  if (!name || !deadline)
    return res.status(400).json({ error: 'Task name and deadline are required.' });
  if (!name.trim())
    return res.status(400).json({ error: 'Task name cannot be empty.' });

  const deadlineDate = new Date(deadline);
  if (isNaN(deadlineDate.getTime()))
    return res.status(400).json({ error: 'Invalid deadline date.' });

  const tasks = readTasks(username);
  const task  = {
    id:        crypto.randomBytes(8).toString('hex'),
    name:      name.trim(),
    deadline:  deadlineDate.toISOString(),
    completed: false,
    createdAt: new Date().toISOString(),
  };

  tasks.push(task);
  writeTasks(username, tasks);
  res.status(201).json(task);
});

app.put('/tasks/:id', (req, res) => {
  const username = getSessionUser(req);
  if (!username) return res.status(401).json({ error: 'Unauthorized. Please log in again.' });

  const tasks = readTasks(username);
  const idx   = tasks.findIndex(t => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Task not found.' });

  tasks[idx] = { ...tasks[idx], ...req.body, id: tasks[idx].id };
  writeTasks(username, tasks);
  res.json(tasks[idx]);
});

app.delete('/tasks/:id', (req, res) => {
  const username = getSessionUser(req);
  if (!username) return res.status(401).json({ error: 'Unauthorized. Please log in again.' });

  let tasks = readTasks(username);
  const len = tasks.length;
  tasks = tasks.filter(t => t.id !== req.params.id);

  if (tasks.length === len)
    return res.status(404).json({ error: 'Task not found.' });

  writeTasks(username, tasks);
  res.json({ message: 'Task deleted.' });
});

// ── Start ─────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n✅  TaskFlow running → http://localhost:${PORT}\n`);
});