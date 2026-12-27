const API = '/api/users';
const $ = (id) => document.getElementById(id);

let users = [];
let loaded = false;
let editingId = null;
let deletingId = null;
let statusTimer;

// ---------- API ----------
async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(explain(data.error));
  return data;
}

function explain(message = '') {
  if (/duplicate entry/i.test(message)) return 'That email is already in the directory. Use a different one.';
  return "The server couldn't complete that. Try again in a moment.";
}

function send(method, url, body) {
  return request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

// ---------- Helpers ----------
// User data always goes in as text, never as HTML, so a name can't run a script
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function initials(name) {
  const words = name.trim().split(/\s+/);
  const first = Array.from(words[0] || '?')[0];
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : '';
  return (first + last).toUpperCase();
}

function announce(message) {
  const status = $('status');
  status.textContent = message;
  status.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => status.classList.remove('show'), 3500);
}

function showError(container, message) {
  const error = container.querySelector('.error');
  error.textContent = message;
  error.hidden = !message;
}

function readForm(form) {
  return {
    name: form.elements.name.value.trim(),
    email: form.elements.email.value.trim(),
    role: form.elements.role.value,
  };
}

// Runs a save with the button disabled, and shows any error inside the form
async function submit(container, button, action) {
  showError(container, '');
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    showError(container, error.message);
  } finally {
    button.disabled = false;
  }
}

// ---------- Rendering ----------
function summarise() {
  if (users.length === 0) return 'No one is in the directory yet.';
  const admins = users.filter((user) => user.role === 'Admin').length;
  const people = users.length === 1 ? '1 person' : `${users.length} people`;
  if (admins === 0) return `${people} in the directory, and no admins.`;
  if (admins === users.length) {
    return users.length === 1 ? '1 person in the directory, an admin.' : `${people} in the directory, all admins.`;
  }
  return `${people} in the directory, ${admins} ${admins === 1 ? 'admin' : 'admins'}.`;
}

function personRow(user) {
  const edit = el('button', { type: 'button', className: 'quiet', textContent: 'Edit' });
  edit.setAttribute('aria-label', `Edit ${user.name}`);
  edit.addEventListener('click', () => {
    editingId = user.id;
    render();
    $('userList').querySelector('.editor input').focus();
  });

  const remove = el('button', { type: 'button', className: 'quiet', textContent: 'Delete' });
  remove.setAttribute('aria-label', `Delete ${user.name}`);
  remove.addEventListener('click', () => askToDelete(user));

  const avatar = el('span', { className: `avatar tone-${user.id % 4}`, textContent: initials(user.name) });
  avatar.setAttribute('aria-hidden', 'true');

  const row = el('li', { className: 'person' },
    avatar,
    el('div', { className: 'identity' },
      el('p', { className: 'who', textContent: user.name }),
      el('p', { className: 'mail', textContent: user.email })),
    el('span', { className: user.role === 'Admin' ? 'rank admin' : 'rank', textContent: user.role }),
    el('div', { className: 'actions' }, edit, remove));
  row.dataset.id = user.id;
  return row;
}

function editorRow(user) {
  const field = (text, control) => el('label', {}, text, control);
  const name = el('input', { type: 'text', name: 'name', value: user.name, required: true, maxLength: 255 });
  const email = el('input', { type: 'email', name: 'email', value: user.email, required: true, maxLength: 255 });
  const role = el('select', { name: 'role' },
    el('option', { value: 'User', textContent: 'User' }),
    el('option', { value: 'Admin', textContent: 'Admin' }));
  role.value = user.role;

  const save = el('button', { type: 'submit', className: 'primary', textContent: 'Save changes' });
  const cancel = el('button', { type: 'button', className: 'quiet', textContent: 'Cancel' });
  const error = el('p', { className: 'error', hidden: true });
  error.setAttribute('role', 'alert');

  const form = el('form', { className: 'editor' },
    field('Name', name), field('Email', email), field('Role', role),
    error, el('div', { className: 'actions' }, save, cancel));
  form.setAttribute('aria-label', `Edit ${user.name}`);

  const close = () => {
    editingId = null;
    render();
    const button = $('userList').querySelector(`[data-id="${user.id}"] button`);
    if (button) button.focus();
  };
  cancel.addEventListener('click', close);
  form.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(form, save, async () => {
      const changes = readForm(form);
      if (!changes.name) throw new Error('Enter a name.');
      await send('PUT', `${API}/${user.id}`, changes);
      users = users.map((item) => (item.id === user.id ? { ...item, ...changes } : item));
      close();
      announce(`Saved changes to ${changes.name}`);
    });
  });
  return el('li', { className: 'person editing' }, form);
}

function showNotice(title, text, button) {
  const notice = $('notice');
  notice.replaceChildren(el('p', {}, el('strong', { textContent: title }), text));
  if (button) notice.append(button);
  notice.hidden = false;
}

function render() {
  if (!loaded) return;
  $('summary').textContent = summarise();
  $('notice').hidden = true;

  const query = $('search').value.trim().toLowerCase();
  const role = document.querySelector('input[name="filter"]:checked').value;
  const visible = users.filter((user) =>
    (!role || user.role === role) &&
    (!query || `${user.name} ${user.email}`.toLowerCase().includes(query)));

  $('userList').replaceChildren(...visible.map((user) => (user.id === editingId ? editorRow(user) : personRow(user))));

  if (users.length === 0) {
    showNotice('Add the first user', 'Fill in the form and they will appear here.');
  } else if (visible.length === 0) {
    const clear = el('button', { type: 'button', className: 'quiet', textContent: 'Show everyone' });
    clear.addEventListener('click', () => {
      $('search').value = '';
      document.querySelector('input[name="filter"][value=""]').checked = true;
      render();
      $('search').focus();
    });
    showNotice('No users match', 'Try another name or email, or show everyone.', clear);
  }
}

// ---------- Actions ----------
async function load() {
  try {
    users = await request(API);
    loaded = true;
    render();
  } catch (error) {
    $('summary').textContent = "The directory didn't load.";
    const retry = el('button', { type: 'button', className: 'quiet', textContent: 'Try again' });
    retry.addEventListener('click', load);
    showNotice('Users are unavailable', error.message, retry);
  }
}

function askToDelete(user) {
  deletingId = user.id;
  $('deleteTitle').textContent = `Delete ${user.name}?`;
  showError($('deleteDialog'), '');
  $('deleteDialog').showModal();
  $('cancelDelete').focus();
}

$('addUserForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  submit(form, form.querySelector('.primary'), async () => {
    const user = readForm(form);
    if (!user.name) throw new Error('Enter a name.');
    const created = await send('POST', API, user);
    form.reset();
    announce(`Added ${created.name}`);
    if (loaded) {
      users = [...users, created];
      render();
    } else {
      load();
    }
    form.elements.name.focus({ preventScroll: true });
  });
});

$('confirmDelete').addEventListener('click', () => {
  const dialog = $('deleteDialog');
  submit(dialog, $('confirmDelete'), async () => {
    const user = users.find((item) => item.id === deletingId);
    await send('DELETE', `${API}/${deletingId}`);
    users = users.filter((item) => item.id !== deletingId);
    dialog.close();
    render();
    announce(`Deleted ${user.name}`);
  });
});

$('cancelDelete').addEventListener('click', () => $('deleteDialog').close());
$('search').addEventListener('input', render);
document.querySelectorAll('input[name="filter"]').forEach((input) => input.addEventListener('change', render));

load();
