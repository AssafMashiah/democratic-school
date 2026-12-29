// The switch on /faculty shows the team of one part of the school: #pre is the יסודי, and #middle or no hash is the חטיבה.
// It runs before the page is drawn. Without scripts everybody shows. Other hashes, such as #top, keep the choice.
{
  const page = document.documentElement;
  const sides = { "#middle": "middle", "#pre": "elementary" };
  const show = () => {
    page.dataset.team = sides[location.hash] || page.dataset.team || "middle";
    for (const link of document.querySelectorAll(".team-switch a")) {
      if (sides[link.hash] === page.dataset.team) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
    // The form for teachers starts with the same part, also after it was sent.
    for (const option of document.querySelectorAll('#teachers-form [name="school"] option')) option.defaultSelected = option.selected = option.value === page.dataset.team;
  };
  show();
  document.addEventListener("DOMContentLoaded", show);
  addEventListener("hashchange", show);
}
