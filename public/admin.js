// Sign-in for the admin pages. Passwords go straight to the auth service and never through this site.
const result = document.querySelector("#form-result");
const authBase = document.querySelector("[data-auth]")?.dataset.auth;

const problems = {
  400: "הפרטים אינם תקינים. סיסמה צריכה 8 עד 72 תווים, עם אות לטינית קטנה, אות לטינית גדולה וספרה.",
  401: "הדוא״ל או הסיסמה אינם נכונים.",
  409: "כבר יש חשבון עם הכתובת הזו. אפשר להיכנס או לאפס סיסמה.",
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
  const names = { login: "כניסה", register: "יצירת חשבון", forgot: "שליחת קישור לאיפוס" };
  const { email, password } = signIn.elements;
  const switches = [...document.querySelectorAll("[data-mode]")];
  let mode = "login";

  const setMode = next => {
    mode = next;
    for (const button of switches) button.hidden = button.dataset.mode === mode;
    document.querySelector("#password-field").hidden = mode === "forgot";
    password.disabled = mode === "forgot";
    password.autocomplete = mode === "register" ? "new-password" : "current-password";
    document.querySelector("#password-rule").hidden = mode !== "register";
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
      const { refreshToken } = await call(mode === "register" ? "/register" : "/login", { email: email.value, password: password.value });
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
