// A deck opens in a popup where there is room for one. On a phone its link opens the deck on a page of its own.
const popup = document.querySelector(".deck-popup");
const steps = popup.querySelectorAll("[data-step]");
const roomy = matchMedia("(min-width: 850px) and (min-height: 500px)");
let deck;
let frame;

const currentSlide = () => Number(frame.contentWindow.location.hash.match(/^#\/(\d+)/)?.[1]) || 1;
function showCount(current = currentSlide()) {
  const count = Number(deck.dataset.slides);
  steps[0].disabled = current <= 1;
  steps[1].disabled = current >= count;
  popup.querySelector("output").value = current + " מתוך " + count;
}

function connect() {
  const inside = frame.contentWindow;
  // Slidev adds every slide to the history. Here one press on Back should still leave the page.
  inside.history.pushState = (...slide) => {
    inside.history.replaceState(...slide);
    showCount();
  };
  inside.addEventListener("hashchange", () => showCount());
  // The arrow keys move between slides at once, and Escape closes the popup from inside the deck too.
  frame.focus();
  inside.addEventListener("keydown", event => {
    if (event.key === "Escape") popup.close();
  });
  showCount();
}

document.querySelector(".decks").addEventListener("click", event => {
  const link = event.target.closest("a[data-deck]");
  if (!link || !roomy.matches || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  deck = link;
  frame = document.createElement("iframe");
  frame.title = popup.querySelector("h2").textContent = deck.dataset.deck;
  frame.allowFullscreen = true;
  frame.addEventListener("load", connect);
  frame.src = deck.href;
  showCount(1);
  popup.append(frame);
  popup.showModal();
});
steps.forEach(button => button.addEventListener("click", () => {
  frame.contentWindow.location.replace(deck.href + "#/" + (currentSlide() + Number(button.dataset.step)));
}));
popup.querySelector(".close").addEventListener("click", () => popup.close());
popup.addEventListener("click", event => {
  if (event.target === popup) popup.close();
});
// Without its frame the deck stops.
popup.addEventListener("close", () => frame.remove());
