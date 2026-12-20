const TOKEN_KEY = "fieldnotes_token";
const USER_KEY = "fieldnotes_user";

const authView = document.querySelector("#auth-view");
const notesView = document.querySelector("#notes-view");
const accountNav = document.querySelector("#account-nav");
const authForm = document.querySelector("#auth-form");
const authMessage = document.querySelector("#auth-message");
const nameField = document.querySelector("#name-field");
const nameInput = document.querySelector("#name-input");
const emailInput = document.querySelector("#email-input");
const passwordInput = document.querySelector("#password-input");
const authTitle = document.querySelector("#auth-title");
const authSubtitle = document.querySelector("#auth-subtitle");
const authSubmit = document.querySelector("#auth-submit");
const signinTab = document.querySelector("#signin-tab");
const signupTab = document.querySelector("#signup-tab");
const noteForm = document.querySelector("#note-form");
const noteTitle = document.querySelector("#note-title");
const noteContent = document.querySelector("#note-content");
const noteMessage = document.querySelector("#note-message");
const notesList = document.querySelector("#notes-list");
const emptyState = document.querySelector("#empty-state");
const noteCount = document.querySelector("#note-count");
const listCount = document.querySelector("#list-count");

let authMode = "signin";
let currentUser = readStoredUser();
let notes = [];

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

function setMessage(element, message = "") {
  element.textContent = message;
  element.hidden = !message;
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  nameField.hidden = !isSignup;
  nameInput.required = isSignup;
  passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
  signinTab.classList.toggle("active", !isSignup);
  signupTab.classList.toggle("active", isSignup);
  signinTab.setAttribute("aria-selected", String(!isSignup));
  signupTab.setAttribute("aria-selected", String(isSignup));
  authTitle.textContent = isSignup ? "Make yourself at home" : "Welcome back";
  authSubtitle.textContent = isSignup
    ? "Create an account for your thoughts."
    : "Pick up right where you left off.";
  authSubmit.querySelector("span:first-child").textContent = isSignup ? "Create account" : "Sign in";
  setMessage(authMessage);
}

function showAuth() {
  authView.hidden = false;
  notesView.hidden = true;
  accountNav.hidden = true;
}

function showNotes() {
  authView.hidden = true;
  notesView.hidden = false;
  accountNav.hidden = false;
  document.querySelector("#welcome-label").textContent = `Hello, ${currentUser.name}`;
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) {
    button.dataset.originalLabel = button.querySelector("span:first-child").textContent;
    button.querySelector("span:first-child").textContent = label;
  } else {
    button.querySelector("span:first-child").textContent = button.dataset.originalLabel || label;
  }
}

async function api(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) signOut();
    throw new Error(data.error || "Something went wrong. Please try again.");
  }
  return data;
}

function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  currentUser = null;
  notes = [];
  showAuth();
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
    .format(new Date(value));
}

function renderNotes() {
  notesList.replaceChildren();
  const total = notes.length;
  noteCount.textContent = String(total);
  listCount.textContent = String(total);
  document.querySelector("#note-count-label").textContent = total === 1 ? "note saved" : "notes saved";
  emptyState.hidden = total !== 0;

  for (const note of notes) {
    const card = document.createElement("article");
    card.className = "note-card";

    const top = document.createElement("div");
    top.className = "note-card-top";
    const title = document.createElement("h3");
    title.textContent = note.title;
    const actions = document.createElement("div");
    actions.className = "note-actions";

    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Edit ${note.title}`);
    edit.addEventListener("click", () => editNote(note));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-note";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${note.title}`);
    remove.addEventListener("click", () => deleteNote(note));
    actions.append(edit, remove);
    top.append(title, actions);

    const content = document.createElement("p");
    content.className = "note-card-content";
    content.textContent = note.content || "No details added.";
    const date = document.createElement("time");
    date.dateTime = note.updated_at;
    date.textContent = `Updated ${formatDate(note.updated_at)}`;
    card.append(top, content, date);
    notesList.append(card);
  }
}

async function loadNotes() {
  const data = await api("/api/notes");
  notes = data.notes;
  renderNotes();
}

async function editNote(note) {
  const title = window.prompt("Update the note title:", note.title);
  if (title === null) return;
  const content = window.prompt("Update the note:", note.content);
  if (content === null) return;
  try {
    await api(`/api/notes/${encodeURIComponent(note.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title, content }),
    });
    await loadNotes();
  } catch (error) {
    window.alert(error.message);
  }
}

async function deleteNote(note) {
  if (!window.confirm(`Delete "${note.title}"? This can't be undone.`)) return;
  try {
    await api(`/api/notes/${encodeURIComponent(note.id)}`, { method: "DELETE" });
    await loadNotes();
  } catch (error) {
    window.alert(error.message);
  }
}

signinTab.addEventListener("click", () => setAuthMode("signin"));
signupTab.addEventListener("click", () => setAuthMode("signup"));
document.querySelector("#signout-button").addEventListener("click", signOut);

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(authMessage);
  setBusy(authSubmit, true, authMode === "signup" ? "Creating account..." : "Signing in...");
  const payload = {
    email: emailInput.value.trim(),
    password: passwordInput.value,
  };
  if (authMode === "signup") payload.name = nameInput.value.trim();

  try {
    const data = await api(`/api/auth/${authMode}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    currentUser = data.user;
    passwordInput.value = "";
    showNotes();
  } catch (error) {
    setMessage(authMessage, error.message);
    return;
  } finally {
    setBusy(authSubmit, false, authMode === "signup" ? "Create account" : "Sign in");
  }
  try {
    await loadNotes();
  } catch (error) {
    setMessage(noteMessage, error.message);
  }
});

noteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(noteMessage);
  const button = document.querySelector("#note-submit");
  setBusy(button, true, "Saving...");
  try {
    await api("/api/notes", {
      method: "POST",
      body: JSON.stringify({ title: noteTitle.value.trim(), content: noteContent.value }),
    });
    noteForm.reset();
    await loadNotes();
  } catch (error) {
    setMessage(noteMessage, error.message);
  } finally {
    setBusy(button, false, "Save note");
  }
});

if (localStorage.getItem(TOKEN_KEY) && currentUser) {
  showNotes();
  loadNotes().catch((error) => {
    setMessage(noteMessage, error.message);
  });
} else {
  signOut();
}
