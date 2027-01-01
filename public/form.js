const form = document.querySelector("#interest-form, #parents-form, #teachers-form, #event-form");
const city = document.querySelector("#city");
const street = document.querySelector("#street");
const list = document.querySelector("#streets");
const helper = document.querySelector("#street-help");
const button = form.querySelector("button");
const result = document.querySelector("#form-result");
if (city) {
const cache = new Map();
const initialHelp = helper.textContent;
let choices = [];
let active = -1;
let generation = 0;
let timer;

function normalize(value) {
  return value.normalize("NFKC").replace(/[\u0591-\u05c7"'׳״]/gu, "").replace(/\s+/gu, " ").trim();
}

function closeChoices() {
  choices = [];
  active = -1;
  list.hidden = true;
  list.replaceChildren();
  street.setAttribute("aria-expanded", "false");
  street.removeAttribute("aria-activedescendant");
}

function select(index) {
  if (index < 0 || !choices[index]) return;
  street.value = choices[index];
  closeChoices();
}

function render(values, query) {
  closeChoices();
  const matches = values.filter(value => normalize(value).includes(query) && normalize(value) !== query);
  const prefixes = matches.filter(value => normalize(value).startsWith(query));
  choices = [...new Set([...prefixes, ...matches])].slice(0, 6);
  if (!choices.length) return;
  list.append(...choices.map((value, index) => {
    const option = document.createElement("li");
    option.id = "street-option-" + index;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.textContent = value;
    option.addEventListener("pointerdown", event => event.preventDefault());
    option.addEventListener("click", () => select(index));
    return option;
  }));
  list.hidden = false;
  street.setAttribute("aria-expanded", "true");
}

async function suggest() {
  const current = ++generation;
  const place = city.value.trim();
  const query = normalize(street.value);
  if (place.length < 2 || query.length < 2) return;
  try {
    if (!cache.has(place)) {
      const response = await fetch("/api/streets?city=" + encodeURIComponent(place));
      if (!response.ok) throw new Error("Street list unavailable");
      const data = await response.json();
      cache.set(place, data.streets);
    }
    if (generation !== current || document.activeElement !== street) return;
    helper.textContent = initialHelp;
    render(cache.get(place), query);
  } catch {
    if (generation === current) helper.textContent = "אפשר להמשיך בהקלדה ידנית.";
  }
}

function queueSuggestions() {
  ++generation;
  clearTimeout(timer);
  closeChoices();
  timer = setTimeout(suggest, 180);
}

city.addEventListener("input", () => { ++generation; clearTimeout(timer); closeChoices(); });
street.addEventListener("input", queueSuggestions);
street.addEventListener("focus", queueSuggestions);
street.addEventListener("blur", () => { ++generation; clearTimeout(timer); closeChoices(); });
street.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    ++generation;
    clearTimeout(timer);
    closeChoices();
    return;
  }
  if (list.hidden) return;
  if (event.key === "Enter" && active >= 0) {
    event.preventDefault();
    select(active);
  }
  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  if (active < 0) active = event.key === "ArrowDown" ? 0 : choices.length - 1;
  else active = (active + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
  [...list.children].forEach((option, index) => option.setAttribute("aria-selected", String(index === active)));
  street.setAttribute("aria-activedescendant", list.children[active].id);
});

const keyboardFields = [...form.querySelectorAll(".fields input, .fields select, input[name=consent]")];

form.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing || event.defaultPrevented ||
      !event.target.matches('input[enterkeyhint="next"]')) return;

  const next = keyboardFields[keyboardFields.indexOf(event.target) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
});

}

// The name of another school is asked for only after "אחר" is chosen. Without scripts both fields show.
const school = document.querySelector("#school");
const otherSchool = document.querySelector("#school-other");
if (school && otherSchool) {
  const typed = otherSchool.querySelector("input");
  const showOther = () => {
    const other = school.value === "אחר";
    otherSchool.hidden = !other;
    typed.required = other;
    if (!other) typed.value = "";
  };
  school.addEventListener("change", showOther);
  showOther();
}

const { phone, email } = form.elements;
function checkContact() {
  const number = phone.value.replace(/[ ()-]/g, "");
  phone.setCustomValidity(number ? (/^\+?[0-9]{9,15}$/.test(number) ? "" : "יש להזין מספר טלפון תקין") :
    email.value ? "" : "יש למלא טלפון או דוא״ל");
}
form.addEventListener("input", checkContact);
checkContact();

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  result.textContent = "שולחים את הטופס…";
  try {
    const response = await fetch(form.action, { method: "POST", body: new URLSearchParams(new FormData(form)) });
    if (response.ok) {
      if (city) window.location.replace("/thanks");
      else {
        result.textContent = (await response.json()).message;
        form.reset();
        checkContact();
      }
      return;
    }
    const body = await response.json();
    result.textContent = body.message;
  } catch {
    result.textContent = "לא הצלחנו לאשר את השליחה. אפשר לנסות שוב.";
  } finally {
    button.disabled = false;
    result.focus();
  }
});
