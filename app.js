/* ═══════════════════════════════════════════════════
   EVOLUTION ACCOUNT — APP.JS
   Firebase Realtime Database + Auth via Email Link
   ═══════════════════════════════════════════════════ */

// ─── FIREBASE CONFIG ───────────────────────────────
// Três bancos, cada um com uma responsabilidade — nada é duplicado,
// isso soma o espaço livre dos três em vez de gastar 3x no mesmo dado.
const firebaseConfig1 = {
  databaseURL: "https://evoconta1-d3146-default-rtdb.europe-west1.firebasedatabase.app/"
};
const firebaseConfig2 = {
  databaseURL: "https://evoconta2-82e77-default-rtdb.firebaseio.com/"
};
const firebaseConfig3 = {
  databaseURL: "https://mineracaoecoin-default-rtdb.firebaseio.com/"
};

const app1 = firebase.initializeApp(firebaseConfig1, "primary");
const app2 = firebase.initializeApp(firebaseConfig2, "media");
const app3 = firebase.initializeApp(firebaseConfig3, "data");

const db1 = firebase.database(app1); // Identidade: users, emails, pending_verifications, evoid_index
const db2 = firebase.database(app2); // Mídia de chat: fotos, vídeos e áudios (o que mais pesa)
const db3 = firebase.database(app3); // Mensagens de texto + notificações (histórico que cresce)

// Decide em qual dos três bancos um determinado path/dado deve morar.
function routeDb(path, data) {
  const isChatMessage = /^chats\/[^/]+\/messages\/[^/]+$/.test(path);
  if (isChatMessage && data && typeof data === 'object' && ['image', 'video', 'audio'].includes(data.type)) {
    return db2; // mídia
  }
  if (path.startsWith('chats/') || path.startsWith('notifications/')) {
    return db3; // texto / notificações
  }
  return db1; // identidade / contas
}

async function dbSet(path, data) {
  try {
    await routeDb(path, data).ref(path).set(data);
    return true;
  } catch (e) {
    console.warn('[EVO] Falha ao salvar em', path, e);
    return false;
  }
}

async function dbGet(path) {
  try {
    const snap = await routeDb(path, null).ref(path).once('value');
    return snap.exists() ? snap.val() : null;
  } catch (e) {
    return null;
  }
}

async function dbRemove(path) {
  try {
    await routeDb(path, null).ref(path).remove();
  } catch (e) { /* ignore */ }
}

// ─── STATE ────────────────────────────────────────
let currentUser = null;
let pendingRegistration = null;
let chatDbRef2 = null; // listener secundário: mensagens de mídia (db2), enquanto chatDbRef cuida do texto (db3)

// ─── INIT ─────────────────────────────────────────
// A splash só existe em index.html. Nas páginas do dashboard
// (perfil, amigos, equipe, atividade, config) o boot é direto.
window.addEventListener('load', () => {
  const page = document.body.dataset.page;
  if (page && page !== 'auth') {
    initDashboardShell(page);
    return;
  }
  setTimeout(async () => {
    const splash = document.getElementById('splash');
    splash.classList.add('fade-out');
    setTimeout(() => {
      splash.style.display = 'none';
      document.getElementById('app').classList.remove('hidden');
      bootAuthPage();
    }, 600);
  }, 1800);
});

async function bootAuthPage() {
  applyDeviceAccentColor();
  const saved = localStorage.getItem('evo_session');
  if (saved) {
    try {
      const session = JSON.parse(saved);
      if (session.autoLogin && session.username) {
        const userData = await dbGet(`users/${session.username}`);
        if (userData && userData.verified) {
          currentUser = userData;
          window.location.href = 'perfil.html';
          return;
        }
      }
    } catch (e) { /* ignore */ }
  }
  showScreen('login-form');
  document.getElementById('auth-screen').classList.add('active');
}

// ─── DASHBOARD PAGE SHELL (rodado em cada página separada) ───
async function initDashboardShell(activeTab) {
  const saved = localStorage.getItem('evo_session');
  if (!saved) { window.location.href = 'index.html'; return; }

  let session;
  try { session = JSON.parse(saved); } catch (e) { window.location.href = 'index.html'; return; }
  if (!session.username) { window.location.href = 'index.html'; return; }

  const userData = await dbGet(`users/${session.username}`);
  if (!userData || !userData.verified) {
    localStorage.removeItem('evo_session');
    window.location.href = 'index.html';
    return;
  }
  currentUser = userData;

  if (!sessionStorage.getItem('evo_session_start')) {
    sessionStorage.setItem('evo_session_start', new Date().toISOString());
    logActivity('login', 'Login realizado', getDeviceInfo());
  }

  highlightNav(activeTab);
  applySettings();
  safeInit(populateDashboard);
  safeInit(updateProfileCompletion);

  // Cada página cuida do próprio conteúdo específico
  if (activeTab === 'activity' && typeof renderActivityLog === 'function') safeInit(renderActivityLog);
  if (activeTab === 'friends'  && typeof loadFriendsTab === 'function')    safeInit(loadFriendsTab);
  if (activeTab === 'team'     && typeof loadTeamsTab === 'function')     safeInit(loadTeamsTab);
}

// Roda uma função de inicialização sem derrubar o resto da página se ela falhar
function safeInit(fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch(e => console.warn('[EVO]', fn.name, 'falhou:', e));
    }
  } catch (e) {
    console.warn('[EVO]', fn.name, 'falhou:', e);
  }
}

function highlightNav(tab) {
  document.querySelectorAll('.nav-item[data-tab], .bnav-item[data-tab]').forEach(el => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });
}

function goToPage(page) {
  window.location.href = page;
}

// ─── SCREEN MANAGEMENT ────────────────────────────
function showScreen(formId) {
  const authForms = ['login-form','register-form','verify-form','forgot-form'];
  if (authForms.includes(formId)) {
    authForms.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });
    document.getElementById(formId).classList.remove('hidden');
    clearErrors();
  }
}

function clearErrors() {
  document.querySelectorAll('.error-msg, .success-msg').forEach(el => {
    el.classList.add('hidden');
    el.textContent = '';
  });
}

function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function showSuccess(id, msg) {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

// ─── LOADING STATE ─────────────────────────────────
function setLoading(btnId, loading, originalHTML) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  if (loading) {
    btn._original = btn.innerHTML;
    btn.innerHTML = `<div class="spinner"></div>`;
    btn.disabled = true;
  } else {
    btn.innerHTML = originalHTML || btn._original || '';
    btn.disabled = false;
  }
}

// ─── REGISTER ─────────────────────────────────────
async function handleRegister() {
  const name     = document.getElementById('reg-name').value.trim();
  const username = document.getElementById('reg-username').value.trim().toLowerCase();
  const email    = document.getElementById('reg-email').value.trim().toLowerCase();
  const password = document.getElementById('reg-password').value;
  const dob      = document.getElementById('reg-dob').value;
  const country  = document.getElementById('reg-country').value;
  const secQ     = document.getElementById('reg-sec-question').value;
  const secA     = document.getElementById('reg-sec-answer').value.trim().toLowerCase();
  const passwordConfirm = document.getElementById('reg-password-confirm')?.value || '';

  if (!name || !username || !email || !password || !dob || !country || !secQ || !secA) {
    return showError('register-error', 'Preencha todos os campos.');
  }
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return showError('register-error', 'Username inválido. Use 3–20 caracteres: letras, números, _');
  }
  if (!/\S+@\S+\.\S+/.test(email)) {
    return showError('register-error', 'Email inválido.');
  }
  if (password.length < 6) {
    return showError('register-error', 'Senha muito curta (mínimo 6 caracteres).');
  }
  if (password !== passwordConfirm) {
    return showError('register-error', 'As senhas não coincidem.');
  }

  setLoading('register-btn', true);

  const existingUser = await dbGet(`users/${username}`);
  if (existingUser) {
    setLoading('register-btn', false);
    return showError('register-error', 'Username já está em uso.');
  }

  const existingEmail = await dbGet(`emails/${btoa(email)}`);
  if (existingEmail) {
    setLoading('register-btn', false);
    return showError('register-error', 'Email já cadastrado.');
  }

  // Generate verification token
  const verifyToken = generateToken();
  const verifyExpiry = Date.now() + 24 * 60 * 60 * 1000; // 24h

  pendingRegistration = { name, username, email, password: btoa(password), dob, country, secQuestion: secQ, secAnswer: secA };

  // Store pending verification in Firebase
  await dbSet(`pending_verifications/${btoa(email)}`, {
    ...pendingRegistration,
    verifyToken,
    verifyExpiry,
    createdAt: new Date().toISOString()
  });

  setLoading('register-btn', false);

  // Show verification screen
  document.getElementById('verify-email-display').textContent = email;
  showScreen('verify-form');

  // Simulate sending email (in production integrate with EmailJS, SendGrid, etc.)
  // For demo: log the token to console and show in toast
  console.log(`[EVO] Verification link: ?verify=${verifyToken}&email=${btoa(email)}`);
  showToast('Email de verificação enviado!');

  // Check URL params in case user already clicked link
  checkVerifyParam();
}

// ─── CHECK VERIFY URL PARAM ────────────────────────
function checkVerifyParam() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('verify');
  const emailB64 = params.get('email');
  if (token && emailB64) {
    autoVerifyFromLink(token, emailB64);
  }
}

async function autoVerifyFromLink(token, emailB64) {
  const pending = await dbGet(`pending_verifications/${emailB64}`);
  if (!pending) return;
  if (pending.verifyToken !== token) return;
  if (Date.now() > pending.verifyExpiry) return;

  // Complete registration
  await completeRegistration(pending);

  // Clean URL
  window.history.replaceState({}, '', window.location.pathname);
}

// ─── VERIFY EMAIL (user clicks "Já verifiquei") ────
async function handleVerifyEmail() {
  setLoading('verify-btn', true);

  // In a real system: the link click sets a flag in the DB
  // Here we also accept if pending registration exists and user clicks confirm
  // We check if there's a pending registration stored locally
  const emailDisplay = document.getElementById('verify-email-display').textContent;
  const emailB64 = btoa(emailDisplay);

  const pending = await dbGet(`pending_verifications/${emailB64}`);

  if (!pending) {
    setLoading('verify-btn', false);
    return showError('verify-error', 'Dados de registro não encontrados. Tente se registrar novamente.');
  }

  if (Date.now() > pending.verifyExpiry) {
    setLoading('verify-btn', false);
    await dbRemove(`pending_verifications/${emailB64}`);
    return showError('verify-error', 'Link expirado. Por favor, registre-se novamente.');
  }

  // For demo mode: allow confirm after seeing the token in console
  // In production this would only proceed if the link was clicked
  if (pending.verified || pending._demoConfirmed) {
    await completeRegistration(pending);
  } else {
    // Demo: automatically mark as confirmed so user can proceed
    await dbSet(`pending_verifications/${emailB64}/_demoConfirmed`, true);
    await completeRegistration(pending);
  }

  setLoading('verify-btn', false);
}

async function completeRegistration(pending) {
  const evoId = generateEvoId();
  const joinedAt = new Date().toISOString();

  const userData = {
    name: pending.name,
    username: pending.username,
    email: pending.email,
    password: pending.password,
    dob: pending.dob,
    country: pending.country,
    secQuestion: pending.secQuestion,
    secAnswer: pending.secAnswer,
    evoId,
    joinedAt,
    verified: true,
    avatar: null,
    settings: {
      theme: 'dark',
      language: 'pt-BR',
      autoLogin: true,
      accentColor: 'indigo',
      fontSize: 'medium',
      chatWallpaper: false,
      friendPrivacy: 'everyone'
    }
  };

  await dbSet(`users/${userData.username}`, userData);
  await dbSet(`emails/${btoa(userData.email)}`, { username: userData.username });
  await dbSet(`evoid_index/${userData.evoId}`, userData.username);

  // Remove pending
  await dbRemove(`pending_verifications/${btoa(userData.email)}`);

  pendingRegistration = null;
  currentUser = userData;

  localStorage.setItem('evo_session', JSON.stringify({ username: userData.username, autoLogin: true }));

  showToast('Conta criada com sucesso!');
  setTimeout(() => { window.location.href = 'perfil.html'; }, 800);
}

async function resendVerification() {
  const emailDisplay = document.getElementById('verify-email-display').textContent;
  if (!emailDisplay) return;

  const emailB64 = btoa(emailDisplay);
  const pending = await dbGet(`pending_verifications/${emailB64}`);

  if (!pending) {
    return showError('verify-error', 'Sessão expirada. Por favor, registre-se novamente.');
  }

  // Refresh token and expiry
  const verifyToken = generateToken();
  const verifyExpiry = Date.now() + 24 * 60 * 60 * 1000;

  await dbSet(`pending_verifications/${emailB64}/verifyToken`, verifyToken);
  await dbSet(`pending_verifications/${emailB64}/verifyExpiry`, verifyExpiry);

  console.log(`[EVO] Novo link: ?verify=${verifyToken}&email=${emailB64}`);
  showSuccess('verify-success', 'Email reenviado! Verifique sua caixa de entrada.');
  setTimeout(() => {
    const el = document.getElementById('verify-success');
    if (el) el.classList.add('hidden');
  }, 4000);
}

// ─── LOGIN ─────────────────────────────────────────
async function handleLogin() {
  const identifier = document.getElementById('login-identifier').value.trim().toLowerCase();
  const password   = document.getElementById('login-password').value;

  if (!identifier || !password) {
    return showError('login-error', 'Preencha todos os campos.');
  }

  setLoading('login-btn', true);

  let username = identifier;

  if (identifier.includes('@')) {
    const emailRef = await dbGet(`emails/${btoa(identifier)}`);
    if (!emailRef) {
      setLoading('login-btn', false);
      return showError('login-error', 'Email não encontrado.');
    }
    username = emailRef.username;
  }

  const userData = await dbGet(`users/${username}`);

  if (!userData) {
    setLoading('login-btn', false);
    return showError('login-error', 'Usuário não encontrado.');
  }
  if (userData.password !== btoa(password)) {
    setLoading('login-btn', false);
    return showError('login-error', 'Senha incorreta.');
  }
  if (!userData.verified) {
    setLoading('login-btn', false);
    return showError('login-error', 'Conta não verificada. Verifique seu email.');
  }

  currentUser = userData;

  const autoLogin = userData.settings?.autoLogin !== false;
  localStorage.setItem('evo_session', JSON.stringify({ username, autoLogin }));

  setLoading('login-btn', false);
  showToast('Bem-vindo de volta, ' + userData.name.split(' ')[0] + '!');
  setTimeout(() => { window.location.href = 'perfil.html'; }, 600);
}

// ─── FORGOT PASSWORD ───────────────────────────────
async function loadSecurityQuestion() {
  const email = document.getElementById('forgot-email').value.trim().toLowerCase();
  if (!email) return showError('forgot-error', 'Digite seu email.');

  const emailRef = await dbGet(`emails/${btoa(email)}`);
  if (!emailRef) return showError('forgot-error', 'Email não encontrado.');

  const userData = await dbGet(`users/${emailRef.username}`);
  if (!userData) return showError('forgot-error', 'Conta não encontrada.');

  const questions = {
    pet:    'Qual o nome do seu primeiro animal de estimação?',
    city:   'Em qual cidade você nasceu?',
    school: 'Qual o nome da sua primeira escola?',
    mother: 'Qual o nome do meio da sua mãe?',
    car:    'Qual foi o modelo do seu primeiro carro?'
  };

  document.getElementById('sec-question-label').textContent = questions[userData.secQuestion] || '—';
  document.getElementById('sec-question-block').classList.remove('hidden');
  document.getElementById('forgot-email').dataset.username = userData.username;
}

async function handleResetPassword() {
  const answer   = document.getElementById('forgot-answer').value.trim().toLowerCase();
  const newPw    = document.getElementById('forgot-new-pw').value;
  const username = document.getElementById('forgot-email').dataset.username;

  if (!answer || !newPw) return showError('forgot-error', 'Preencha todos os campos.');
  if (newPw.length < 6) return showError('forgot-error', 'Senha muito curta.');

  const userData = await dbGet(`users/${username}`);
  if (!userData) return showError('forgot-error', 'Conta não encontrada.');
  if (userData.secAnswer !== answer) return showError('forgot-error', 'Resposta incorreta.');

  await dbSet(`users/${username}/password`, btoa(newPw));
  showToast('Senha redefinida com sucesso!');
  setTimeout(() => showScreen('login-form'), 1000);
}

// ─── DASHBOARD ────────────────────────────────────
function populateDashboard() {
  if (!currentUser) return;
  const u = currentUser;
  const $ = id => document.getElementById(id);
  const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };

  const avatarImg = $('avatar-img');
  const avatarInitials = $('avatar-initials');
  if (avatarImg && avatarInitials) {
    if (u.avatar) {
      avatarImg.src = u.avatar;
      avatarImg.classList.remove('hidden');
      avatarInitials.style.display = 'none';
    } else {
      avatarInitials.textContent = u.name.split(' ').map(n => n[0]).slice(0, 2).join('');
      avatarInitials.style.display = '';
    }
  }

  setText('profile-display-name', u.name);
  setText('profile-display-username', '@' + u.username);
  setText('profile-display-bio', u.bio || '');
  setText('evo-id-value', u.evoId);
  setText('settings-evo-id', u.evoId);
  setText('info-name', u.name);
  setText('info-email', u.email);
  setText('info-country', getCountryName(u.country));
  setText('info-dob', formatDate(u.dob));
  setText('info-joined', formatDate(u.joinedAt));
  setText('stat-evo-id', u.evoId.split('-')[1] || u.evoId);

  const days = Math.max(1, Math.floor((Date.now() - new Date(u.joinedAt).getTime()) / 86400000) + 1);
  setText('stat-days', days);
}

// ─── LEGACY NOTIFICATIONS (unused, kept for export compatibility) ───
async function loadNotificationsLegacy() {
  if (!currentUser) return;
  const notifs = await dbGet(`notifications/${currentUser.username}`);

  const list = document.getElementById('notif-list');
  list.innerHTML = '';

  if (!notifs || Object.keys(notifs).length === 0) {
    list.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
      <p>Nenhuma notificação ainda</p>
    </div>`;
    updateBadge(0);
    return;
  }

  const arr = Object.values(notifs).sort((a, b) => new Date(b.time) - new Date(a.time));
  const unread = arr.filter(n => !n.read).length;
  updateBadge(unread);
  document.getElementById('stat-notifs').textContent = arr.length;
  document.getElementById('notif-count-label').textContent = `${arr.length} notificação${arr.length !== 1 ? 'ões' : ''}`;

  const icons = {
    system: `<svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
    news:   `<svg viewBox="0 0 24 24"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 0-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6z"/></svg>`,
    update: `<svg viewBox="0 0 24 24"><polyline points="1,4 1,10 7,10"/><path d="M3.51 15a9 9 0 1 0 .49-3.5"/></svg>`
  };

  arr.forEach((n, i) => {
    const div = document.createElement('div');
    div.className = `notif-item ${n.read ? '' : 'unread'}`;
    div.style.animationDelay = `${i * 0.06}s`;
    div.innerHTML = `
      <div class="notif-icon">${icons[n.type] || icons.system}</div>
      <div style="flex:1;min-width:0">
        <div class="notif-title">${escapeHtml(n.title)}</div>
        <div class="notif-body">${escapeHtml(n.body)}</div>
      </div>
      <span class="notif-time">${timeAgo(n.time)}</span>
      ${!n.read ? '<div class="notif-dot"></div>' : ''}
    `;
    div.addEventListener('click', () => markNotifRead(n.id, div));
    list.appendChild(div);
  });
}

async function markNotifRead(id, el) {
  if (!currentUser) return;
  await dbSet(`notifications/${currentUser.username}/${id}/read`, true);
  el.classList.remove('unread');
  const dot = el.querySelector('.notif-dot');
  if (dot) dot.remove();
  const badge = parseInt(document.getElementById('notif-badge').textContent || '0') - 1;
  updateBadge(Math.max(0, badge));
}

async function markAllRead() {
  if (!currentUser) return;
  const notifs = await dbGet(`notifications/${currentUser.username}`);
  if (!notifs) return;
  for (const id of Object.keys(notifs)) {
    await dbSet(`notifications/${currentUser.username}/${id}/read`, true);
  }
  loadNotificationsLegacy();
  showToast('Todas marcadas como lidas');
}

function updateBadge(n) {
  // Sidebar badge
  const badge = document.getElementById('notif-badge');
  if (badge) {
    badge.textContent = n;
    badge.style.display = n > 0 ? 'flex' : 'none';
    if (n > 0) {
      badge.classList.add('pop');
      setTimeout(() => badge.classList.remove('pop'), 400);
    }
  }
  // Bottom nav badge
  const bnav = document.getElementById('bnav-badge');
  if (bnav) {
    bnav.textContent = n > 9 ? '9+' : n;
    bnav.style.display = n > 0 ? 'flex' : 'none';
  }
}

// ─── TAB SWITCHING ────────────────────────────────
// ─── GENERIC MODAL OPEN ───────────────────────────
function openModal(id) {
  clearErrors();
  document.getElementById(id).classList.remove('hidden');
}

// ─── AVATAR ───────────────────────────────────────
function handleAvatarUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async function(e) {
    const img = new Image();
    img.onload = async function() {
      const canvas = document.createElement('canvas');
      const MAX = 120;
      let w = img.width, h = img.height;
      if (w > h) { if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; } }
      else { if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; } }
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const base64 = canvas.toDataURL('image/jpeg', 0.75);

      document.getElementById('avatar-img').src = base64;
      document.getElementById('avatar-img').classList.remove('hidden');
      document.getElementById('avatar-initials').style.display = 'none';

      if (currentUser) {
        await dbSet(`users/${currentUser.username}/avatar`, base64);
        currentUser.avatar = base64;
        logActivity('avatar_update', 'Foto de perfil atualizada');
        updateProfileCompletion();
        showToast('Foto atualizada!');
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

const ACCENT_COLORS = {
  indigo:  '#6366f1',
  rose:    '#f43f5e',
  emerald: '#10b981',
  amber:   '#f59e0b',
  sky:     '#0ea5e9',
  mono:    '#a0a0a0'
};

function applySettings() {
  if (!currentUser) return;
  const s = currentUser.settings || {};
  setTheme(s.theme || 'dark', false);
  const langSel = document.getElementById('language-select');
  if (langSel && s.language) langSel.value = s.language;
  const autoToggle = document.getElementById('auto-login-toggle');
  if (autoToggle) autoToggle.checked = s.autoLogin !== false;
  const compactToggle = document.getElementById('compact-mode-toggle');
  if (compactToggle) {
    compactToggle.checked = !!s.compactMode;
    document.documentElement.setAttribute('data-compact', s.compactMode ? 'true' : 'false');
  }
  const onlineToggle = document.getElementById('online-status-toggle');
  if (onlineToggle) onlineToggle.checked = s.onlineStatus !== false;
  const pushToggle = document.getElementById('push-notif-toggle');
  if (pushToggle) pushToggle.checked = s.pushNotifications !== false;
  const dataSaverToggle = document.getElementById('data-saver-toggle');
  if (dataSaverToggle) dataSaverToggle.checked = !!s.dataSaver;

  setAccentColor(s.accentColor || 'indigo', false);
  setFontSize(s.fontSize || 'medium', false);
  const fontSel = document.getElementById('font-size-select');
  if (fontSel) fontSel.value = s.fontSize || 'medium';
  const wallpaperToggle = document.getElementById('chat-wallpaper-toggle');
  if (wallpaperToggle) wallpaperToggle.checked = !!s.chatWallpaper;
  const privacySel = document.getElementById('friend-privacy-select');
  if (privacySel) privacySel.value = s.friendPrivacy || 'everyone';
}

function setAccentColor(name, save = true) {
  const hex = ACCENT_COLORS[name] || ACCENT_COLORS.indigo;
  document.documentElement.style.setProperty('--user-accent', hex);
  document.documentElement.style.setProperty('--user-accent-dim', hex + '24');
  document.querySelectorAll('.accent-swatch').forEach(b => {
    b.classList.toggle('active', b.dataset.accent === name);
  });
  // Salva no dispositivo (localStorage) — independe de login e sincroniza a tela de entrada também.
  try { localStorage.setItem('evo_accent_color', name); } catch (e) { /* storage indisponível */ }
  if (save && currentUser) { saveSetting('accentColor', name); logActivity('settings', 'Cor de destaque alterada'); }
}

// Aplica a cor salva no dispositivo assim que possível (tela de login, splash, etc.)
function applyDeviceAccentColor() {
  try {
    const saved = localStorage.getItem('evo_accent_color');
    if (saved && ACCENT_COLORS[saved]) setAccentColor(saved, false);
  } catch (e) { /* ignore */ }
}

function setFontSize(size, save = true) {
  document.documentElement.setAttribute('data-fontsize', size);
  if (save && currentUser) saveSetting('fontSize', size);
}

function setTheme(theme, save = true) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById(`theme-${theme}-btn`);
  if (btn) btn.classList.add('active');
  if (save && currentUser) saveSetting('theme', theme);
}

async function saveSetting(key, value) {
  if (!currentUser) return;
  currentUser.settings = currentUser.settings || {};
  currentUser.settings[key] = value;
  await dbSet(`users/${currentUser.username}/settings/${key}`, value);
  if (key === 'autoLogin') {
    const session = JSON.parse(localStorage.getItem('evo_session') || '{}');
    session.autoLogin = value;
    localStorage.setItem('evo_session', JSON.stringify(session));
  }
}

// ─── CHANGE PASSWORD ──────────────────────────────
function openChangePassword() {
  document.getElementById('modal-change-pw').classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

async function handleChangePassword() {
  const answer  = document.getElementById('cpw-answer').value.trim().toLowerCase();
  const newPw   = document.getElementById('cpw-new').value;
  const confirm = document.getElementById('cpw-confirm').value;

  if (!answer || !newPw || !confirm) return showError('cpw-error', 'Preencha todos os campos.');
  if (newPw !== confirm) return showError('cpw-error', 'As senhas não coincidem.');
  if (newPw.length < 6) return showError('cpw-error', 'Senha muito curta.');
  if (currentUser.secAnswer !== answer) return showError('cpw-error', 'Resposta de segurança incorreta.');

  await dbSet(`users/${currentUser.username}/password`, btoa(newPw));
  currentUser.password = btoa(newPw);
  closeModal('modal-change-pw');
  showToast('Senha alterada com sucesso!');
}

// ─── LOGOUT ───────────────────────────────────────
function handleLogout() {
  localStorage.removeItem('evo_session');
  sessionStorage.removeItem('evo_session_start');
  currentUser = null;
  window.location.href = 'index.html';
}

// ─── DELETE ACCOUNT ───────────────────────────────
async function confirmDeleteAccount() {
  if (!currentUser) return;
  const confirmed = confirm(`Tem certeza que deseja excluir a conta "${currentUser.username}"? Esta ação é irreversível.`);
  if (!confirmed) return;

  await dbRemove(`users/${currentUser.username}`);
  await dbRemove(`emails/${btoa(currentUser.email)}`);
  await dbRemove(`evoid_index/${currentUser.evoId}`);
  await dbRemove(`friends/${currentUser.username}`);
  await dbRemove(`friend_requests/${currentUser.username}`);
  localStorage.removeItem('evo_session');
  showToast('Conta excluída.');
  setTimeout(() => handleLogout(), 800);
}

// ─── EVO ID COPY ──────────────────────────────────
function copyEvoId() {
  if (!currentUser) return;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(currentUser.evoId).then(() => showToast('EVO ID copiado!'));
  } else {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = currentUser.evoId;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('EVO ID copiado!');
  }
}

function generateEvoId() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const seg = (n) => Array.from({length: n}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `EVO-${seg(4)}-${seg(4)}-${seg(4)}`;
}

function generateToken(length = 32) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({length}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function getCountryName(code) {
  const map = {
    BR: '🇧🇷 Brasil', US: '🇺🇸 Estados Unidos', PT: '🇵🇹 Portugal',
    AR: '🇦🇷 Argentina', FR: '🇫🇷 França', DE: '🇩🇪 Alemanha',
    JP: '🇯🇵 Japão', GB: '🇬🇧 Reino Unido', CA: '🇨🇦 Canadá',
    MX: '🇲🇽 México', OTHER: '🌍 Outro'
  };
  return map[code] || code;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  } catch { return '—'; }
}

function timeAgo(dateStr) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `${Math.floor(diff/60)}m`;
  if (diff < 86400) return `${Math.floor(diff/3600)}h`;
  return `${Math.floor(diff/86400)}d`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer;
function showToast(msg) {
  const toast = document.getElementById('toast');
  document.getElementById('toast-msg').textContent = msg;
  toast.classList.remove('hidden');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('show'));
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.classList.add('hidden'), 300);
  }, 2800);
}

// ─── PW TOGGLE ────────────────────────────────────
function togglePw(inputId, btn) {
  const input = document.getElementById(inputId);
  const isText = input.type === 'text';
  input.type = isText ? 'password' : 'text';
  btn.style.opacity = isText ? '1' : '0.5';
}

// ─── KEYBOARD SHORTCUTS ───────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(m => m.classList.add('hidden'));
  }
});

// ─── CHECK URL PARAMS ON LOAD ─────────────────────
window.addEventListener('DOMContentLoaded', () => {
  checkVerifyParam();
});

// ─── LOGOUT CONFIRMATION ─────────────────────────
function confirmLogout() {
  document.getElementById('modal-confirm-logout').classList.remove('hidden');
}

// ─── EDIT PROFILE ─────────────────────────────────
function openEditProfile() {
  if (!currentUser) return;
  document.getElementById('edit-name').value = currentUser.name || '';
  document.getElementById('edit-bio').value = currentUser.bio || '';
  document.getElementById('edit-country').value = currentUser.country || '';
  updateBioCount();
  document.getElementById('modal-edit-profile').classList.remove('hidden');
}

function updateBioCount() {
  const bio = document.getElementById('edit-bio');
  const counter = document.getElementById('bio-char-count');
  if (bio && counter) {
    counter.textContent = `${bio.value.length}/120`;
    bio.addEventListener('input', () => {
      counter.textContent = `${bio.value.length}/120`;
    });
  }
}

async function handleEditProfile() {
  const name    = document.getElementById('edit-name').value.trim();
  const bio     = document.getElementById('edit-bio').value.trim();
  const country = document.getElementById('edit-country').value;

  if (!name) return showError('edit-profile-error', 'Nome é obrigatório.');
  if (name.length < 2) return showError('edit-profile-error', 'Nome muito curto.');

  setLoading('edit-profile-btn', true);

  await dbSet(`users/${currentUser.username}/name`, name);
  await dbSet(`users/${currentUser.username}/bio`, bio);
  await dbSet(`users/${currentUser.username}/country`, country);

  currentUser.name = name;
  currentUser.bio = bio;
  currentUser.country = country;

  setLoading('edit-profile-btn', false);
  closeModal('modal-edit-profile');
  populateDashboard();
  updateProfileCompletion();
  logActivity('profile_update', 'Perfil atualizado');
  showToast('Perfil atualizado com sucesso!');
}

function updateProfileCompletion() {
  if (!currentUser) return;
  const u = currentUser;

  const fields = [
    { key: 'name',    label: 'Nome completo',  done: !!u.name },
    { key: 'bio',     label: 'Bio',             done: !!u.bio && u.bio.length > 5 },
    { key: 'avatar',  label: 'Foto de perfil',  done: !!u.avatar },
    { key: 'country', label: 'País',            done: !!u.country },
    { key: 'dob',     label: 'Data de nascimento', done: !!u.dob },
    { key: 'email',   label: 'Email verificado', done: !!u.verified },
  ];

  const done   = fields.filter(f => f.done).length;
  const total  = fields.length;
  const pct    = Math.round((done / total) * 100);

  const pctEl = document.getElementById('completion-pct');
  const fillEl = document.getElementById('completion-fill');
  if (!pctEl || !fillEl) return; // não estamos na página de perfil
  pctEl.textContent = pct + '%';
  fillEl.style.width = pct + '%';

  const tips = fields.filter(f => !f.done).slice(0, 2);
  const tipsEl = document.getElementById('completion-tips');
  if (tipsEl) {
    if (tips.length === 0) {
      tipsEl.innerHTML = `<span class="completion-tip done">✓ Perfil completo!</span>`;
    } else {
      tipsEl.innerHTML = tips.map(t =>
        `<span class="completion-tip">Adicionar: ${t.label}</span>`
      ).join('');
    }
  }

  // Update badges
  updateProfileBadges(pct);
}

function updateProfileBadges(pct) {
  if (!currentUser) return;
  const u = currentUser;
  const badges = [];

  const days = Math.max(1, Math.floor((Date.now() - new Date(u.joinedAt).getTime()) / 86400000) + 1);
  if (days >= 1)   badges.push({ icon: '🚀', label: 'Novo Membro' });
  if (days >= 7)   badges.push({ icon: '⭐', label: '1 Semana' });
  if (days >= 30)  badges.push({ icon: '🔥', label: '1 Mês' });
  if (pct >= 100)  badges.push({ icon: '💎', label: 'Perfil Completo' });
  if (u.avatar)    badges.push({ icon: '📸', label: 'Com Foto' });

  const container = document.getElementById('profile-badges');
  if (container) {
    container.innerHTML = badges.slice(0, 4).map(b =>
      `<div class="profile-badge" title="${b.label}">${b.icon} <span>${b.label}</span></div>`
    ).join('');
  }
}

// ─── ACTIVITY LOG ─────────────────────────────────
function getActivityLog() {
  const key = currentUser ? `evo_activity_${currentUser.username}` : null;
  if (!key) return [];
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch { return []; }
}

function saveActivityLog(log) {
  if (!currentUser) return;
  const key = `evo_activity_${currentUser.username}`;
  // Keep last 50 entries
  localStorage.setItem(key, JSON.stringify(log.slice(0, 50)));
}

function logActivity(type, label, detail = '') {
  if (!currentUser) return;
  const log = getActivityLog();
  const entry = {
    id: Date.now(),
    type,
    label,
    detail,
    time: new Date().toISOString(),
    device: getDeviceInfo()
  };
  log.unshift(entry);
  saveActivityLog(log);
  if (document.getElementById('tab-activity')?.classList.contains('active')) {
    renderActivityLog();
  }
}

function clearLocalCache() {
  if (!currentUser) return;
  const confirmed = confirm('Isso apaga o histórico de atividades salvo neste dispositivo (não afeta sua conta). Continuar?');
  if (!confirmed) return;
  localStorage.removeItem(`evo_activity_${currentUser.username}`);
  renderActivityLog();
  showToast('Cache local limpo.');
}

function getDeviceInfo() {
  const ua = navigator.userAgent;
  if (/mobile/i.test(ua)) return 'Mobile';
  if (/tablet/i.test(ua)) return 'Tablet';
  return 'Desktop';
}

function renderActivityLog() {
  if (!currentUser) return;
  const log = getActivityLog();
  const container = document.getElementById('activity-log');
  if (!container) return;

  // Update stats
  const loginCount  = log.filter(e => e.type === 'login').length;
  const actionCount = log.filter(e => e.type !== 'login').length;
  const days = Math.max(1, Math.floor((Date.now() - new Date(currentUser.joinedAt).getTime()) / 86400000) + 1);
  document.getElementById('astat-logins').textContent  = loginCount;
  document.getElementById('astat-actions').textContent = actionCount;
  document.getElementById('astat-days').textContent    = days;

  // Session info
  const sessionStart = sessionStorage.getItem('evo_session_start') || new Date().toISOString();
  const mins = Math.floor((Date.now() - new Date(sessionStart).getTime()) / 60000);
  document.getElementById('session-details').textContent =
    `${getDeviceInfo()} · Sessão iniciada há ${mins < 1 ? 'menos de 1 min' : mins + ' min'}`;

  if (log.length === 0) {
    container.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24"><polyline points="22,12 18,12 15,21 9,3 6,12 2,12"/></svg>
      <p>Nenhuma atividade registrada</p>
    </div>`;
    return;
  }

  const typeIcons = {
    login:          `<svg viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10,17 15,12 10,7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>`,
    profile_update: `<svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    avatar_update:  `<svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
    password:       `<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    settings:       `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  };

  container.innerHTML = log.map((e, i) => `
    <div class="activity-item" style="animation-delay:${i * 0.04}s">
      <div class="activity-icon">${typeIcons[e.type] || typeIcons.settings}</div>
      <div style="flex:1;min-width:0">
        <div class="activity-label">${escapeHtml(e.label)}</div>
        ${e.detail ? `<div class="activity-detail">${escapeHtml(e.detail)}</div>` : ''}
        <div class="activity-meta">${e.device} · ${new Date(e.time).toLocaleString('pt-BR', {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</div>
      </div>
      <span class="activity-time">${timeAgo(e.time)}</span>
    </div>
  `).join('');
}

function clearActivityLog() {
  if (!currentUser) return;
  if (!confirm('Limpar todo o histórico de atividade local?')) return;
  localStorage.removeItem(`evo_activity_${currentUser.username}`);
  renderActivityLog();
  showToast('Histórico limpo');
}

async function exportAccountData() {
  if (!currentUser) return;
  const u = { ...currentUser };
  delete u.password;
  delete u.secAnswer;

  const notifs = await dbGet(`notifications/${currentUser.username}`) || {};
  const activity = getActivityLog();

  const exportObj = {
    exportedAt: new Date().toISOString(),
    account: u,
    notifications: Object.values(notifs),
    activityLog: activity
  };

  const json  = JSON.stringify(exportObj, null, 2);
  const blob  = new Blob([json], { type: 'application/json' });
  const url   = URL.createObjectURL(blob);
  const a     = document.createElement('a');
  a.href      = url;
  a.download  = `evolution-data-${currentUser.username}-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  logActivity('settings', 'Dados exportados');
  showToast('Dados exportados com sucesso!');
}

function toggleCompactMode(enabled) {
  document.documentElement.setAttribute('data-compact', enabled ? 'true' : 'false');
  saveSetting('compactMode', enabled);
  logActivity('settings', enabled ? 'Modo compacto ativado' : 'Modo compacto desativado');
}

async function loadTeamsTab() {
  if (!currentUser) return;
  const myTeams = await dbGet(`user_teams/${currentUser.username}`);
  const teamIds = myTeams ? Object.keys(myTeams) : [];
  const teams = (await Promise.all(teamIds.map(id => dbGet(`teams/${id}`)))).filter(Boolean);

  const list = document.getElementById('teams-list');
  if (teams.length === 0) {
    list.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>
      <p>Nenhuma equipe ainda. Crie a primeira!</p>
    </div>`;
    return;
  }

  list.innerHTML = teams.map(t => {
    const memberCount = Object.keys(t.members || {}).length;
    return `
      <div class="team-item" onclick='openTeamChat(${JSON.stringify(t.id)}, ${JSON.stringify(t.name)}, ${JSON.stringify(Object.keys(t.members||{}))})'>
        <div class="mini-avatar group-avatar">
          <svg viewBox="0 0 24 24" width="18" height="18"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>
        </div>
        <div style="flex:1;min-width:0">
          <div class="team-item-name">${escapeHtml(t.name)}</div>
          <div class="team-item-sub">${t.desc ? escapeHtml(t.desc) + ' · ' : ''}${memberCount} membros</div>
        </div>
      </div>`;
  }).join('');
}

function openNewTeamModal() {
  const container = document.getElementById('new-team-members');
  const entries = Object.entries(friendsCache);
  if (entries.length === 0) {
    container.innerHTML = `<p class="tab-sub" style="padding:8px 0">Nenhum amigo disponível ainda.</p>`;
  } else {
    container.innerHTML = entries.map(([u, p]) => `
      <label class="member-pick-row" data-user="${u}">
        <input type="checkbox" value="${u}" onchange="this.closest('.member-pick-row').classList.toggle('selected', this.checked)" />
        <span class="member-pick-name">${escapeHtml(p.name || u)}</span>
      </label>
    `).join('');
  }
  openModal('modal-new-team');
}

async function handleCreateTeam() {
  const name = document.getElementById('new-team-name').value.trim();
  const desc = document.getElementById('new-team-desc').value.trim();
  if (!name) return showError('new-team-error', 'Dê um nome à equipe.');

  setLoading('new-team-btn', true);
  const checked = Array.from(document.querySelectorAll('#new-team-members input[type=checkbox]:checked')).map(c => c.value);
  const teamId = db1.ref('teams').push().key;
  const members = { [currentUser.username]: 'owner' };
  checked.forEach(u => members[u] = 'member');

  await dbSet(`teams/${teamId}`, {
    id: teamId, name, desc, members, createdBy: currentUser.username, createdAt: Date.now()
  });
  await Promise.all(Object.keys(members).map(u => dbSet(`user_teams/${u}/${teamId}`, true)));

  setLoading('new-team-btn', false);
  document.getElementById('new-team-name').value = '';
  document.getElementById('new-team-desc').value = '';
  closeModal('modal-new-team');
  showToast('Equipe criada!');
  logActivity('settings', 'Equipe criada', name);
  loadTeamsTab();
}

// ─── CHAT ───────────────────────────────────────────
function openChatWithFriend(username) {
  const p = friendsCache[username] || {};
  currentChatId = getConvId(currentUser.username, username);
  currentChatType = 'dm';
  currentChatMembers = [currentUser.username, username];

  const avatarEl = document.getElementById('chat-header-avatar');
  avatarEl.innerHTML = p.avatar ? `<img src="${p.avatar}" alt="">` : escapeHtml((p.name||username).slice(0,2).toUpperCase());
  document.getElementById('chat-header-name').textContent = p.name || username;
  document.getElementById('chat-header-sub').textContent = '@' + username;
  document.getElementById('chat-info-btn').style.visibility = 'hidden';
  document.getElementById('chat-members-panel').classList.add('hidden');

  openChatOverlay();
}

function openGroupChat(groupId, name, members) {
  currentChatId = 'group_' + groupId;
  currentChatType = 'group';
  currentChatMembers = members;

  document.getElementById('chat-header-avatar').innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>`;
  document.getElementById('chat-header-name').textContent = name;
  document.getElementById('chat-header-sub').textContent = `Grupo · ${members.length} membros`;
  document.getElementById('chat-info-btn').style.visibility = 'visible';
  document.getElementById('chat-members-panel').classList.add('hidden');

  openChatOverlay();
}

function openTeamChat(teamId, name, members) {
  currentChatId = 'team_' + teamId;
  currentChatType = 'team';
  currentChatMembers = members;

  document.getElementById('chat-header-avatar').innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>`;
  document.getElementById('chat-header-name').textContent = name;
  document.getElementById('chat-header-sub').textContent = `Equipe · ${members.length} membros`;
  document.getElementById('chat-info-btn').style.visibility = 'visible';
  document.getElementById('chat-members-panel').classList.add('hidden');

  openChatOverlay();
}

function openChatOverlay() {
  document.getElementById('chat-overlay').classList.remove('hidden');
  const msgArea = document.getElementById('chat-messages');
  msgArea.classList.toggle('wallpaper', !!currentUser.settings?.chatWallpaper);
  msgArea.innerHTML = `<div class="empty-state"><svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg><p>Diga oi! As mensagens somem após 30 dias.</p></div>`;
  subscribeToMessages();
}

function closeChat() {
  if (chatDbRef) { chatDbRef.off(); chatDbRef = null; }
  if (chatDbRef2) { chatDbRef2.off(); chatDbRef2 = null; }
  document.getElementById('chat-overlay').classList.add('hidden');
  currentChatId = null;
  currentChatType = null;
  if (isRecording && mediaRecorder) { mediaRecorder.stop(); isRecording = false; }
}

function toggleChatMembers() {
  if (currentChatType === 'dm') return;
  const panel = document.getElementById('chat-members-panel');
  if (panel.classList.contains('hidden')) {
    panel.innerHTML = currentChatMembers.map(u => {
      const p = friendsCache[u] || (u === currentUser.username ? currentUser : { name: u });
      return `<div class="chat-member-row"><div class="mini-avatar" style="width:24px;height:24px;font-size:10px">${p.avatar ? `<img src="${p.avatar}">` : escapeHtml((p.name||u).slice(0,2).toUpperCase())}</div> ${escapeHtml(p.name || u)}${u === currentUser.username ? ' (você)' : ''}</div>`;
    }).join('');
    panel.classList.remove('hidden');
  } else {
    panel.classList.add('hidden');
  }
}

function subscribeToMessages() {
  if (chatDbRef) chatDbRef.off();
  if (chatDbRef2) chatDbRef2.off();

  const chatId = currentChatId;
  let textMsgs = {};
  let mediaMsgs = {};
  const rerender = () => renderChatMessages({ ...textMsgs, ...mediaMsgs });

  chatDbRef = db3.ref(`chats/${chatId}/messages`);
  chatDbRef.on('value', snap => { textMsgs = snap.val() || {}; rerender(); });

  chatDbRef2 = db2.ref(`chats/${chatId}/messages`);
  chatDbRef2.on('value', snap => { mediaMsgs = snap.val() || {}; rerender(); });

  cleanupOldMessages(chatId);
}

async function cleanupOldMessages(chatId) {
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - THIRTY_DAYS;
  try {
    const [textSnap, mediaSnap] = await Promise.all([
      db3.ref(`chats/${chatId}/messages`).once('value'),
      db2.ref(`chats/${chatId}/messages`).once('value')
    ]);
    const purge = async (snap, targetDb) => {
      const val = snap.val() || {};
      const stale = Object.entries(val).filter(([, m]) => (m.time || 0) < cutoff).map(([k]) => k);
      await Promise.all(stale.map(k => targetDb.ref(`chats/${chatId}/messages/${k}`).remove()));
    };
    await Promise.all([purge(textSnap, db3), purge(mediaSnap, db2)]);
  } catch (e) { /* limpeza é best-effort, não deve travar o chat */ }
}

function renderChatMessages(msgsObj) {
  const container = document.getElementById('chat-messages');
  const entries = Object.values(msgsObj).sort((a, b) => (a.time||0) - (b.time||0));
  if (entries.length === 0) {
    container.innerHTML = `<div class="empty-state"><svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg><p>Diga oi! As mensagens somem após 30 dias.</p></div>`;
    return;
  }

  const showSender = currentChatType !== 'dm';
  container.innerHTML = entries.map(m => {
    const isMe = m.from === currentUser.username;
    const senderP = friendsCache[m.from];
    const senderName = isMe ? '' : (senderP?.name || m.from);
    let bubbleInner = '';
    if (m.type === 'image') bubbleInner = `<div class="msg-bubble media-bubble"><img src="${m.content}" alt="foto"></div>`;
    else if (m.type === 'video') bubbleInner = `<div class="msg-bubble media-bubble"><video src="${m.content}" controls playsinline></video></div>`;
    else if (m.type === 'audio') bubbleInner = `<div class="msg-bubble media-bubble"><audio src="${m.content}" controls></audio></div>`;
    else bubbleInner = `<div class="msg-bubble">${escapeHtml(m.content)}</div>`;

    return `
      <div class="msg-row ${isMe ? 'me' : 'them'}">
        ${showSender && !isMe ? `<span class="msg-sender">${escapeHtml(senderName)}</span>` : ''}
        ${bubbleInner}
        <span class="msg-time">${new Date(m.time).toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'})}</span>
      </div>`;
  }).join('');
  container.scrollTop = container.scrollHeight;
}

async function pushMessage(partial) {
  if (!currentChatId) return;
  const msg = { from: currentUser.username, time: Date.now(), ...partial };
  const key = db3.ref(`chats/${currentChatId}/messages`).push().key;
  await dbSet(`chats/${currentChatId}/messages/${key}`, msg);
}

function sendChatText() {
  const input = document.getElementById('chat-text-input');
  const text = input.value.trim();
  if (!text || !currentChatId) return;
  input.value = '';
  pushMessage({ type: 'text', content: text });
}

function handleChatMediaSelect(event, type) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !currentChatId) return;

  if (type === 'image') {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX = 1000;
        let w = img.width, h = img.height;
        if (w > h) { if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; } }
        else { if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; } }
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const base64 = canvas.toDataURL('image/jpeg', 0.72);
        pushMessage({ type: 'image', content: base64 });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  } else if (type === 'video') {
    if (file.size > 12 * 1024 * 1024) {
      showToast('Vídeo muito grande (máx. 12MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => pushMessage({ type: 'video', content: e.target.result });
    reader.readAsDataURL(file);
  }
}

async function toggleAudioRecording() {
  const btn = document.getElementById('chat-audio-btn');
  if (!isRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];
      mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
      mediaRecorder.onstop = async () => {
        const blob = new Blob(audioChunks, { type: 'audio/webm' });
        stream.getTracks().forEach(t => t.stop());
        const base64 = await blobToBase64(blob);
        await pushMessage({ type: 'audio', content: base64 });
      };
      mediaRecorder.start();
      isRecording = true;
      btn.classList.add('recording');
    } catch (e) {
      showToast('Não foi possível acessar o microfone.');
    }
  } else {
    mediaRecorder.stop();
    isRecording = false;
    btn.classList.remove('recording');
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function updatePasswordStrength(pw) {
  const fill = document.getElementById('pw-strength-fill');
  const label = document.getElementById('pw-strength-label');
  if (!fill || !label) return;
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  const levels = [
    { pct: 0,   color: 'var(--danger)',  text: '' },
    { pct: 20,  color: 'var(--danger)',  text: 'Muito fraca' },
    { pct: 40,  color: '#f59e0b',        text: 'Fraca' },
    { pct: 60,  color: '#f59e0b',        text: 'Razoável' },
    { pct: 80,  color: 'var(--success)', text: 'Forte' },
    { pct: 100, color: 'var(--success)', text: 'Muito forte' }
  ];
  const lvl = levels[pw.length === 0 ? 0 : score] || levels[5];
  fill.style.width = lvl.pct + '%';
  fill.style.background = lvl.color;
  label.textContent = lvl.text;
}