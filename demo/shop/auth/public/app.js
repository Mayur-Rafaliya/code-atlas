const app = document.querySelector('#app');
const form = document.querySelector('#login');

form.addEventListener('submit', event => {
  event.preventDefault();
  form.querySelector('button').textContent = 'Signing in…';
  login(form.email.value, form.password.value);
});

async function login(email, password) {
  const res = await fetch('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const data = await res.json();
  if (!res.ok) return showError(data.error);
  const me = await (await fetch('/me')).json();
  showAccount(me);
}

function showError(message) {
  form.querySelector('.error').textContent = message;
  form.querySelector('button').textContent = 'Sign in';
}

function showAccount(me) {
  app.replaceChildren(); // clear the login form
  app.insertAdjacentHTML('beforeend', `<h1>Welcome back, ${escapeHtml(me.name)}</h1><p>Signed in as ${escapeHtml(me.email)}</p>`);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
