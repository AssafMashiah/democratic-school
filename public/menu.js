{
  const toggle = document.querySelector(".menu-toggle");
  const header = toggle.closest("header");
  const setOpen = open => toggle.setAttribute("aria-expanded", String(open));
  toggle.hidden = false;
  toggle.onclick = () => setOpen(toggle.getAttribute("aria-expanded") !== "true");
  document.addEventListener("click", event => {
    if (!header.contains(event.target) || event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      toggle.focus();
    }
  });
  header.addEventListener("focusout", event => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) setOpen(false);
  });
}
// A menu that opens from an arrow closes with a click outside it or the Escape key.
for (const menu of document.querySelectorAll(".split-menu")) {
  document.addEventListener("click", event => {
    if (!menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  });
}
