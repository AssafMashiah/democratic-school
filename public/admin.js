// Sign-in for the admin pages. Passwords go straight to the auth service and never through this site.
const result = document.querySelector("#form-result");
const authBase = document.querySelector("[data-auth]")?.dataset.auth;

const problems = {
  400: "הפרטים אינם תקינים. סיסמה צריכה 8 עד 72 תווים, עם אות לטינית קטנה, אות לטינית גדולה וספרה.",
  401: "הדוא״ל או הסיסמה אינם נכונים.",
  429: "ניסיונות רבים. אפשר לנסות שוב מאוחר יותר.",
};

async function call(path, body) {
  const response = await fetch(authBase + path, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer?.success) throw Object.assign(new Error("refused"), { status: response.status });
  return answer.data;
}

function show(message, failed = false) {
  result.classList.toggle("error", failed);
  result.textContent = message;
  result.focus();
}

async function run(form, work, messages = {}) {
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  result.textContent = "";
  try {
    await work();
  } catch (error) {
    show(messages[error.status] || problems[error.status] || "שירות הכניסה לא ענה. אפשר לנסות שוב.", true);
  } finally {
    button.disabled = false;
  }
}

const signIn = document.querySelector("#sign-in");
if (signIn) {
  const names = { login: "כניסה", forgot: "שליחת קישור לאיפוס" };
  const { email, password } = signIn.elements;
  const switches = [...document.querySelectorAll("[data-mode]")];
  let mode = "login";

  const setMode = next => {
    mode = next;
    for (const button of switches) button.hidden = button.dataset.mode === mode;
    document.querySelector("#password-field").hidden = mode === "forgot";
    password.disabled = mode === "forgot";
    signIn.querySelector("[type=submit]").textContent = names[mode];
    result.textContent = "";
  };
  for (const button of switches) button.addEventListener("click", () => setMode(button.dataset.mode));

  signIn.addEventListener("submit", event => {
    event.preventDefault();
    run(signIn, async () => {
      if (mode === "forgot") {
        await call("/forgot-password", { email: email.value });
        show("אם יש חשבון עם הכתובת הזו, נשלח אליה קישור לאיפוס הסיסמה.");
        return;
      }
      const { refreshToken } = await call("/login", { email: email.value, password: password.value });
      const response = await fetch("/admin/session", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) {
        show((await response.json()).message, true);
        return;
      }
      location.reload();
    });
  });
}

const account = document.querySelector("#account");
if (account) {
  const token = new URLSearchParams(location.search).get("token") || "";
  const expired = { 400: "הקישור אינו תקין או שפג תוקפו.", 401: "הקישור אינו תקין או שפג תוקפו.", 404: "הקישור אינו תקין או שפג תוקפו." };
  const form = document.querySelector("#new-password");
  if (form) {
    form.addEventListener("submit", event => {
      event.preventDefault();
      run(form, async () => {
        await call("/reset-password", { token, newPassword: form.elements.password.value });
        form.hidden = true;
        show("הסיסמה נשמרה. אפשר להיכנס איתה עכשיו.");
      }, { ...expired, 400: "הקישור פג או שהסיסמה אינה עומדת בדרישות." });
    });
  } else {
    call("/confirm-email?token=" + encodeURIComponent(token))
      .then(() => show("כתובת הדוא״ל אושרה."), error => show(expired[error.status] || "שירות הכניסה לא ענה. אפשר לנסות שוב.", true));
  }
}

// The event form: a saved place fills in the place and its Google fields, which show only for another place.
const savedPlace = document.querySelector("#saved-place");
if (savedPlace) {
  const list = savedPlace.querySelector("select");
  const { elements } = list.form;
  const names = ["location", "google_address", "map_url"];
  const matches = option => names.every(name => (option.dataset[name] ?? "") === elements[name].value.trim());
  const saved = [...list.options].slice(1);
  const show = () => { document.querySelector("#other-place").hidden = Boolean(list.value); };
  const fill = () => { for (const name of names) elements[name].value = list.selectedOptions[0].dataset[name] ?? ""; };
  savedPlace.hidden = false;
  list.value = saved.find(matches)?.value ?? "";
  // The only saved place is the likely one for a new event.
  if (saved.length === 1 && names.every(name => !elements[name].value)) {
    list.value = saved[0].value;
    fill();
  }
  show();
  list.addEventListener("change", () => {
    fill();
    show();
    if (!list.value) elements.location.focus();
  });
}

// The number of places matters only when registration is open. A hidden number is still saved.
const capacity = document.querySelector("#capacity");
if (capacity) {
  const { registration_open: open, capacity: seats } = document.querySelector("#event").elements;
  const sync = () => { capacity.hidden = !open.checked && seats.validity.valid; };
  sync();
  open.addEventListener("change", sync);
}

// The fields of a new WhatsApp group show only when it is chosen in the event form.
const group = document.querySelector("#group");
if (group) {
  const fields = document.querySelector("#new-group");
  const sync = () => {
    fields.hidden = group.value !== "new";
    for (const input of fields.querySelectorAll("input")) input.required = !fields.hidden;
  };
  sync();
  group.addEventListener("change", () => {
    sync();
    if (!fields.hidden) fields.querySelector("input").focus();
  });
}

// Questions and answers in the event form.
for (const questions of document.querySelectorAll("fieldset.questions[data-max]")) {
  const add = questions.querySelector("[data-add]");
  const pairs = () => questions.querySelectorAll(".pair");
  const sync = () => { add.hidden = pairs().length >= Number(questions.dataset.max); };
  add.addEventListener("click", () => {
    add.before(questions.querySelector("template").content.cloneNode(true));
    [...pairs()].at(-1).querySelector("input").focus();
    sync();
  });
  questions.addEventListener("click", event => {
    if (!event.target.closest("[data-remove]")) return;
    event.target.closest(".pair").remove();
    sync();
    (add.hidden ? questions.querySelector("input") : add).focus();
  });
  sync();
}

// Event images are made smaller here, so a photo straight from a phone is fine. Drawing it again also drops
// what the camera wrote into the file, such as where it was taken.
async function shrink(file, { type, side, limit }) {
  const picture = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  for (let scale = Math.min(1, side / Math.max(picture.width, picture.height)); ; scale *= .8) {
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const context = canvas.getContext("2d");
    if (type === "image/jpeg") {
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(done => canvas.toBlob(done, type, .82));
    if (!blob) throw new Error("The image could not be drawn");
    if (blob.size <= limit) return blob;
  }
}

for (const input of document.querySelectorAll("[data-upload]")) {
  const status = input.closest(".image").querySelector("[role=status]");
  input.addEventListener("change", async () => {
    if (!input.files[0]) return;
    status.textContent = "";
    input.disabled = true;
    let problem = "הקובץ אינו תמונה שאפשר לפתוח. מתאימים JPG, PNG ו־WebP.";
    try {
      const { type, side, limit } = input.dataset;
      const image = await shrink(input.files[0], { type, side: Number(side), limit: Number(limit) });
      problem = "התמונה לא נשמרה. אפשר לנסות שוב.";
      const response = await fetch(input.dataset.upload, { method: "POST", headers: { "Content-Type": type }, body: image });
      if (!response.ok) {
        problem = (await response.json()).message;
        throw new Error("refused");
      }
      location.assign(location.pathname + "?saved=1");
    } catch {
      status.textContent = problem;
      input.value = "";
      input.disabled = false;
    }
  });
}

// A click copies the text of a box. When the browser does not allow it, the text is selected instead.
for (const box of document.querySelectorAll("[data-copy]")) {
  const label = box.querySelector("[role=status] > span");
  const before = label.textContent;
  let timer;
  box.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(box.dataset.copy);
      label.textContent = "הועתק";
    } catch {
      getSelection().selectAllChildren(box.querySelector("bdi") ?? document.querySelector(".app-address bdi"));
      label.textContent = "סומן, אפשר להעתיק";
    }
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = before; }, 2500);
  });
}

// The forms of a page and of a team member (/admin/pages, /admin/team): photos show as small pictures in place of the lines of text that hold them.
for (const form of document.querySelectorAll("#page-form, #member-form")) {
  let changed = false;
  const pictures = field => {
    const source = field.querySelector("textarea");
    const list = document.createElement("div");
    const add = document.createElement("label");
    const file = document.createElement("input");
    const status = document.createElement("p");
    const read = () => source.value.split("\n").filter(line => line.trim()).map(line => {
      const [url, ...alt] = line.split("|");
      return { url: url.trim(), alt: alt.join("|").trim() };
    });
    const write = images => {
      source.value = images.map(({ url, alt }) => url + " | " + alt.replace(/\s+/g, " ")).join("\n");
      changed = true;
    };
    const button = (label, action) => Object.assign(document.createElement("button"), { type: "button", className: "btn small ghost", textContent: label, onclick: action });
    const draw = () => {
      const images = read();
      list.replaceChildren(...images.map((image, i) => {
        const row = document.createElement("div");
        const alt = Object.assign(document.createElement("input"), { value: image.alt, maxLength: 200, placeholder: "מה רואים בתמונה?" });
        alt.setAttribute("aria-label", "תיאור התמונה");
        alt.addEventListener("input", () => { images[i].alt = alt.value; write(images); });
        const redraw = next => { write(next); draw(); };
        row.append(Object.assign(document.createElement("img"), { src: image.url, alt: "" }), alt,
          ...(i ? [button("הקדמה", () => redraw(images.with(i - 1, image).with(i, images[i - 1])))] : []),
          button("הסרה", () => redraw(images.toSpliced(i, 1))));
        return row;
      }));
      add.hidden = images.length >= Number(field.dataset.max);
    };
    list.className = "picture-list";
    add.className = "btn small";
    file.type = "file";
    file.accept = "image/jpeg,image/png,image/webp";
    add.append("הוספת תמונה", file);
    status.setAttribute("role", "status");
    source.hidden = true;
    field.append(list, add, status);
    file.addEventListener("change", async () => {
      if (!file.files[0]) return;
      status.textContent = "התמונה נשמרת…";
      file.disabled = true;
      let problem = "הקובץ אינו תמונה שאפשר לפתוח. מתאימים JPG, PNG ו־WebP.";
      try {
        const image = await shrink(file.files[0], { type: "image/jpeg", side: 1400, limit: Number(field.dataset.limit) });
        problem = "התמונה לא נשמרה. אפשר לנסות שוב.";
        const response = await fetch(field.dataset.store, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: image });
        const answer = await response.json();
        if (!response.ok) {
          problem = answer.message;
          throw new Error("refused");
        }
        write([...read(), { url: answer.url, alt: "" }]);
        draw();
        list.querySelector("div:last-child input").focus();
        status.textContent = "";
      } catch {
        status.textContent = problem;
      }
      file.value = "";
      file.disabled = false;
    });
    draw();
  };
  form.querySelectorAll(".pictures").forEach(pictures);

  const parts = form.querySelector(".parts");
  if (parts) {
    const add = parts.querySelector("[data-add-part]");
    const all = () => [...parts.querySelectorAll(":scope > .part")];
    const sync = () => { add.hidden = all().length >= Number(parts.dataset.max); };
    add.addEventListener("click", () => {
      add.before(parts.querySelector("template").content.cloneNode(true));
      const part = all().at(-1);
      part.querySelectorAll(".pictures").forEach(pictures);
      part.querySelector("input").focus();
      changed = true;
      sync();
    });
    parts.addEventListener("click", event => {
      const part = event.target.closest(".part");
      if (!part) return;
      if (event.target.closest("[data-up]") && part.previousElementSibling) part.previousElementSibling.before(part);
      else if (event.target.closest("[data-down]") && part.nextElementSibling?.matches(".part")) part.nextElementSibling.after(part);
      else if (event.target.closest("[data-drop]")) part.remove();
      else return;
      changed = true;
      (part.isConnected ? event.target : add).focus();
      sync();
    });
    parts.addEventListener("input", event => {
      if (event.target.name === "section_title") event.target.closest(".part").querySelector("[data-name]").textContent = event.target.value || "ללא כותרת";
    });
    sync();
  }
  form.addEventListener("input", () => { changed = true; });
  form.addEventListener("submit", () => { changed = false; });
  addEventListener("beforeunload", event => { if (changed) event.preventDefault(); });
}
