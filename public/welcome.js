const el = id => document.getElementById(id);
const visitKey = 'mizan:intro:seen';

const messages = {
  401: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
  409: 'اسم المستخدم محجوز. اختَر اسمًا آخر.',
  422: 'راجع اسم المستخدم وكلمة المرور حسب الشروط الموضّحة.',
  429: 'انتظر قليلًا قبل المحاولة مجددًا.'
};

async function api(path, method = 'GET', body, expectedUser) {
  const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
  if (expectedUser) headers['X-Mizan-User'] = expectedUser;
  const response = await fetch('./api/' + path, {
    method,
    credentials: 'same-origin',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
  return response.json();
}

export function initWelcome(editor) {
  const dialog = el('welcomeDialog');
  const form = el('authForm');
  const accountTools = el('accountTools');
  const pageURL = new URL(window.location.href);
  let available = false;
  let user = null;
  let hasSavedKit = false;
  let mode = 'login';
  let busy = false;
  let leftIntro = false;
  let authVersion = 0;

  function renderAccount(snapshot) {
    user = snapshot.user;
    hasSavedKit = Boolean(snapshot.kit);
    editor.setUser(user);
    el('authChoices').hidden = !available || Boolean(user);
    el('accountOpen').hidden = !available || Boolean(user);
    el('signOut').hidden = !user;
    accountTools.hidden = !user;
    el('loadKit').disabled = !hasSavedKit || busy;
    el('guestStart').textContent = user ? 'العودة إلى الاستوديو' : 'جرّب كضيف';
    if (user) el('accountStatus').textContent = 'حسابك المحلي: ' + user.username;
    else el('accountStatus').textContent = '';
  }

  function lock(value) {
    busy = value;
    for (const id of ['authSubmit', 'authSwitch', 'authBack', 'saveKit', 'signOut']) el(id).disabled = value;
    el('loadKit').disabled = value || !hasSavedKit;
    form.setAttribute('aria-busy', String(value));
  }

  function show(which) {
    const intro = which === 'intro';
    mode = which;
    el('welcomeIntro').hidden = !intro;
    el('authPanel').hidden = intro;
    el('authFeedback').textContent = '';
    el('password').value = '';
    if (!intro) {
      const signingUp = which === 'signup';
      el('authTitle').textContent = signingUp ? 'إنشاء حساب' : 'تسجيل الدخول';
      el('authSubmit').textContent = signingUp ? 'إنشاء الحساب' : 'دخول';
      el('authSwitch').textContent = signingUp ? 'عندك حساب؟ سجّل الدخول' : 'حساب جديد';
      el('password').autocomplete = signingUp ? 'new-password' : 'current-password';
      el('authHint').hidden = !signingUp;
    }
    if (!dialog.open) dialog.showModal();
    (intro ? el('guestStart') : el('username')).focus({ preventScroll: true });
  }

  function leave() {
    leftIntro = true;
    try { sessionStorage.setItem(visitKey, '1'); } catch { /* Private browsing. */ }
    if (pageURL.searchParams.has('welcome')) {
      pageURL.searchParams.delete('welcome');
      history.replaceState(history.state, '', pageURL);
    }
    if (dialog.open) dialog.close();
    el('password').value = '';
    el('workspace').focus({ preventScroll: true });
  }

  el('guestStart').onclick = leave;
  el('welcomeSkip').onclick = leave;
  el('replayWelcome').onclick = () => show('intro');
  el('introLogin').onclick = el('accountOpen').onclick = () => show('login');
  el('introSignup').onclick = () => show('signup');
  el('authBack').onclick = () => show('intro');
  el('authSwitch').onclick = () => show(mode === 'login' ? 'signup' : 'login');
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!busy) leave();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !available) return;
    lock(true);
    el('authFeedback').textContent = 'جارٍ التحقق…';
    try {
      const snapshot = await api(mode, 'POST', {
        username: el('username').value.trim(), password: el('password').value
      });
      authVersion++;
      renderAccount(snapshot);
      leave();
      el('accountStatus').textContent = snapshot.kit
        ? 'تم الدخول. يمكنك فتح هويتك المحفوظة أو حفظ التصميم الحالي.'
        : 'أهلًا ' + user.username + '. يمكنك الآن حفظ هويتك في الحساب.';
    } catch (error) {
      el('authFeedback').textContent = messages[error.status] || 'تعذّر الاتصال بالخادم المحلي. حاول مجددًا.';
    } finally { lock(false); }
  });

  function returnToGuest() {
    authVersion++;
    renderAccount({ user: null, kit: null });
    editor.restoreGuest();
  }

  el('signOut').onclick = async () => {
    if (busy) return;
    lock(true);
    try {
      await api('logout', 'POST', {});
      returnToGuest();
      el('notice').textContent = 'تم تسجيل الخروج واستعادة مسودة الضيف.';
    } catch { el('accountStatus').textContent = 'تعذّر تسجيل الخروج. أعد المحاولة.'; }
    finally { lock(false); }
  };

  async function accountKit(save) {
    if (busy || !user) return;
    lock(true);
    try {
      const snapshot = await api('session');
      if (snapshot.user?.username !== user.username) {
        returnToGuest();
        el('notice').textContent = 'تغيّرت الجلسة. سجّل الدخول لفتح هويتك.';
        return;
      }
      if (save) {
        await api('saved-kit', 'PUT', editor.readDraft(), user.username);
        hasSavedKit = true;
        el('accountStatus').textContent = 'حُفظت الهوية في حساب ' + user.username + '.';
      } else if (snapshot.kit) {
        editor.setDraft(snapshot.kit);
        el('accountStatus').textContent = 'فُتحت الهوية المحفوظة في حسابك.';
      }
    } catch (error) {
      el('accountStatus').textContent = error.status === 422
        ? 'أدخل اسم العلامة باللغتين قبل الحفظ.' : 'تعذّر إكمال العملية. حاول مجددًا.';
    } finally { lock(false); }
  }
  el('saveKit').onclick = () => accountKit(true);
  el('loadKit').onclick = () => accountKit(false);

  let seen = false;
  try { seen = sessionStorage.getItem(visitKey) === '1'; } catch { /* Show intro on first visit. */ }
  if (!seen || pageURL.searchParams.has('welcome')) show('intro');
  if (!document.querySelector('meta[name="kit-api"]')) return;
  const initialVersion = authVersion;
  api('session').then(snapshot => {
    if (authVersion !== initialVersion) return;
    available = true;
    renderAccount(snapshot);
    if (snapshot.user && snapshot.kit && !leftIntro) editor.setDraft(snapshot.kit);
  }).catch(() => { /* The guest editor stays available when the API is offline. */ });
}
