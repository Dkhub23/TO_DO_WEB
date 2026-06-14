/* ════════════════════════════════════════════════════════
   TaskFlow — Frontend Logic
   Works for both index.html (auth) and dashboard.html
════════════════════════════════════════════════════════ */

const API = '';   // same origin

// ── Session ──────────────────────────────────────────────

function getToken()    { return localStorage.getItem('tf_token'); }
function getUsername() { return localStorage.getItem('tf_username'); }

function saveSession(token, username) {
  localStorage.setItem('tf_token', token);
  localStorage.setItem('tf_username', username);
}

function clearSession() {
  localStorage.removeItem('tf_token');
  localStorage.removeItem('tf_username');
}

function authHeaders() {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` };
}

// ── Theme ─────────────────────────────────────────────────

function getTheme() { return localStorage.getItem('tf_theme') || 'dark'; }

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('tf_theme', theme);
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

// Apply theme immediately on every page load
applyTheme(getTheme());

// ── Route guard ───────────────────────────────────────────

(function routeGuard() {
  const onDash  = window.location.pathname.includes('dashboard');
  const onIndex = !onDash;

  if (onDash && !getToken()) {
    window.location.href = 'index.html';
    return;
  }
  if (onIndex && getToken()) {
    window.location.href = 'dashboard.html';
    return;
  }

  if (onDash) initDashboard();
})();

/* ════════════════════════════════════════════════════════
   AUTH PAGE
════════════════════════════════════════════════════════ */

function switchTab(tab) {
  const loginForm    = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const tabLogin     = document.getElementById('tab-login');
  const tabRegister  = document.getElementById('tab-register');

  hideAlert('auth-alert');

  if (tab === 'login') {
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    tabLogin.classList.add('active');
    tabRegister.classList.remove('active');
  } else {
    loginForm.classList.add('hidden');
    registerForm.classList.remove('hidden');
    tabLogin.classList.remove('active');
    tabRegister.classList.add('active');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const btn      = document.getElementById('login-btn');
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  if (!username || !password) return showAlert('auth-alert', 'Please fill in all fields.', 'error');

  btn.disabled    = true;
  btn.textContent = 'Signing in…';

  try {
    const res  = await fetch(`${API}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed.');

    saveSession(data.token, data.username);
    window.location.href = 'dashboard.html';
  } catch (err) {
    showAlert('auth-alert', err.message, 'error');
    btn.disabled    = false;
    btn.textContent = 'Sign In →';
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const btn      = document.getElementById('register-btn');
  const username = document.getElementById('reg-username').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirm  = document.getElementById('reg-confirm').value;

  if (!username || !password || !confirm)
    return showAlert('auth-alert', 'Please fill in all fields.', 'error');
  if (password !== confirm)
    return showAlert('auth-alert', 'Passwords do not match.', 'error');
  if (username.length < 3)
    return showAlert('auth-alert', 'Username must be at least 3 characters.', 'error');
  if (password.length < 4)
    return showAlert('auth-alert', 'Password must be at least 4 characters.', 'error');

  btn.disabled    = true;
  btn.textContent = 'Creating account…';

  try {
    const res  = await fetch(`${API}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed.');

    saveSession(data.token, data.username);
    window.location.href = 'dashboard.html';
  } catch (err) {
    showAlert('auth-alert', err.message, 'error');
    btn.disabled    = false;
    btn.textContent = 'Create Account →';
  }
}

/* ════════════════════════════════════════════════════════
   DASHBOARD
════════════════════════════════════════════════════════ */

let tasks        = [];
let refreshTimer = null;

async function initDashboard() {
  const navUser = document.getElementById('nav-username');
  if (navUser) navUser.textContent = getUsername();

  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) themeBtn.textContent = getTheme() === 'dark' ? '☀️' : '🌙';

  const dl = document.getElementById('task-deadline');
  if (dl) {
    dl.value = toLocalISO(new Date(Date.now() + 3600000));
    dl.min   = toLocalISO(new Date());
  }

  await loadTasks();
  refreshTimer = setInterval(() => renderTable(), 30000);
}

async function loadTasks() {
  try {
    const res = await fetch(`${API}/tasks`, { headers: authHeaders() });

    if (res.status === 401) {
      clearSession();
      window.location.href = 'index.html';
      return;
    }
    if (!res.ok) {
      showToast('Could not load tasks. Please refresh.', 'error');
      return;
    }

    tasks = await res.json();
    renderTable();
  } catch (err) {
    // Network error — do NOT logout, just warn
    showToast('Network error. Is the server running?', 'error');
  }
}

// ── Status logic ──────────────────────────────────────────

function getStatus(task) {
  if (task.completed) return 'COMPLETED';
  const diff = new Date(task.deadline).getTime() - Date.now();
  if (diff < 0)          return 'EXPIRED';
  if (diff <= 5 * 60000) return 'ALMOST';
  return 'PENDING';
}

const STATUS_ICON = { COMPLETED:'✔', PENDING:'⏳', EXPIRED:'✕', ALMOST:'⚠' };

// ── Render ────────────────────────────────────────────────

function renderTable() {
  const tbody   = document.getElementById('task-tbody');
  const emptyEl = document.getElementById('empty-state');
  const countEl = document.getElementById('task-count');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (tasks.length === 0) {
    emptyEl.classList.remove('hidden');
    updateStats([]);
    return;
  }

  emptyEl.classList.add('hidden');

  const order  = { ALMOST:0, PENDING:1, COMPLETED:2, EXPIRED:3 };
  const sorted = [...tasks].sort((a,b) => (order[getStatus(a)]??4) - (order[getStatus(b)]??4));

  sorted.forEach(task => {
    const status = getStatus(task);
    const tr     = document.createElement('tr');
    tr.innerHTML = `
      <td class="task-name-cell" title="${escHtml(task.name)}">${escHtml(task.name)}</td>
      <td class="deadline-cell">${formatDeadline(task.deadline)}</td>
      <td><span class="status-badge status-${status}">${STATUS_ICON[status]} ${status}</span></td>
      <td class="actions-cell">
        <button class="btn-complete" ${task.completed ? 'disabled title="Already completed"' : `onclick="markComplete('${task.id}')"`}>
          ✔ Done
        </button>
        <button class="btn-delete" onclick="deleteTask('${task.id}')">🗑 Delete</button>
      </td>`;
    tbody.appendChild(tr);
  });

  updateStats(tasks);
  if (countEl) countEl.textContent = `${tasks.length} task${tasks.length !== 1 ? 's' : ''}`;
}

function updateStats(taskList) {
  const statuses = taskList.map(t => getStatus(t));
  const total    = taskList.length;
  const done     = statuses.filter(s => s === 'COMPLETED').length;
  const pending  = statuses.filter(s => s === 'PENDING' || s === 'ALMOST').length;
  const expired  = statuses.filter(s => s === 'EXPIRED').length;
  const pct      = total > 0 ? Math.round((done / total) * 100) : 0;

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('stat-total',   total);
  set('stat-done',    done);
  set('stat-pending', pending);
  set('stat-expired', expired);
  set('prod-pct',     `${pct}%`);
  set('task-count',   `${total} task${total !== 1 ? 's' : ''}`);

  const fill = document.getElementById('prod-fill');
  if (fill) fill.style.width = `${pct}%`;
}

// ── Add task ──────────────────────────────────────────────

async function handleAddTask(e) {
  e.preventDefault();

  // Always grab button by ID — never use e.submitter (can be null)
  const btn      = document.getElementById('add-task-btn');
  const name     = document.getElementById('task-name').value.trim();
  const deadline = document.getElementById('task-deadline').value;

  if (!name)     return showAlert('add-alert', 'Please enter a task name.', 'error');
  if (!deadline) return showAlert('add-alert', 'Please pick a deadline.', 'error');

  const dl = new Date(deadline);
  if (isNaN(dl.getTime())) return showAlert('add-alert', 'Invalid date.', 'error');
  if (dl <= new Date())    return showAlert('add-alert', 'Deadline must be in the future.', 'error');

  btn.disabled  = true;
  btn.innerHTML = 'Adding…';

  try {
    const res  = await fetch(`${API}/tasks`, {
      method:  'POST',
      headers: authHeaders(),
      body:    JSON.stringify({ name, deadline: dl.toISOString() }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add task.');

    tasks.push(data);
    renderTable();

    document.getElementById('task-name').value    = '';
    document.getElementById('task-deadline').value = toLocalISO(new Date(Date.now() + 3600000));

    hideAlert('add-alert');
    showToast(`"${name}" added! ✨`, 'success');
  } catch (err) {
    showAlert('add-alert', err.message, 'error');
  } finally {
    btn.disabled  = false;
    btn.innerHTML = '<span>＋</span> Add Task';
  }
}

// ── Mark complete ─────────────────────────────────────────

async function markComplete(id) {
  try {
    const res  = await fetch(`${API}/tasks/${id}`, {
      method:  'PUT',
      headers: authHeaders(),
      body:    JSON.stringify({ completed: true }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update task.');

    const idx = tasks.findIndex(t => t.id === id);
    if (idx !== -1) tasks[idx] = data;
    renderTable();
    showToast('Task completed! 🎉', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Delete task ───────────────────────────────────────────

async function deleteTask(id) {
  const task = tasks.find(t => t.id === id);
  if (!confirm(`Delete "${task?.name}"?`)) return;

  try {
    const res = await fetch(`${API}/tasks/${id}`, {
      method:  'DELETE',
      headers: authHeaders(),
    });
    if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Delete failed.'); }

    tasks = tasks.filter(t => t.id !== id);
    renderTable();
    showToast('Task deleted.', 'info');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Logout ────────────────────────────────────────────────

async function handleLogout() {
  try {
    await fetch(`${API}/logout`, { method: 'POST', headers: authHeaders() });
  } catch { /* ignore */ }
  clearInterval(refreshTimer);
  clearSession();
  window.location.href = 'index.html';
}

/* ════════════════════════════════════════════════════════
   UTILITIES
════════════════════════════════════════════════════════ */

function showAlert(id, msg, type) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `alert alert-${type}`;
  el.textContent = (type === 'error' ? '⚠ ' : '✔ ') + msg;
  el.classList.remove('hidden');
}

function hideAlert(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icons = { success:'✅', error:'❌', info:'ℹ️' };
  toast.innerHTML = `<span>${icons[type]||'ℹ️'}</span><span>${escHtml(msg)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity    = '0';
    toast.style.transition = 'opacity .3s';
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatDeadline(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month:'short', day:'numeric', year:'numeric',
    hour:'2-digit', minute:'2-digit',
  });
}

function toLocalISO(date) {
  const pad = n => String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}