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

function step(delta) {
  const target = currentSlide() + delta;
  if (target >= 1 && target <= Number(deck.dataset.slides)) frame.contentWindow.location.replace(deck.href + "#/" + target);
}
// Hebrew reads from right to left, so the left arrow is the next slide, as on the buttons. Slidev alone does the opposite.
function pressKey(event) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "Escape") popup.close();
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  step(event.key === "ArrowLeft" ? 1 : -1);
}

function connect() {
  const inside = frame.contentWindow;
  // Slidev adds every slide to the history. Here one press on Back should still leave the page.
  inside.history.pushState = (...slide) => {
    inside.history.replaceState(...slide);
    showCount();
  };
  inside.addEventListener("hashchange", () => showCount());
  // The keys work at once, and before Slidev sees them.
  frame.focus();
  inside.addEventListener("keydown", pressKey, true);
  showCount();
}

document.querySelector(".decks").addEventListener("click", event => {
  const link = event.target.closest('a[target="_blank"]');
  if (!link || !roomy.matches || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  // The small slides open the same deck as the button of their card.
  deck = link.closest("section").querySelector("a[data-deck]");
  frame = document.createElement("iframe");
  frame.title = popup.querySelector("h2").textContent = deck.dataset.deck;
  frame.allowFullscreen = true;
  frame.addEventListener("load", connect);
  frame.src = deck.href;
  showCount(1);
  popup.append(frame);
  popup.showModal();
});
steps.forEach(button => button.addEventListener("click", () => step(Number(button.dataset.step))));
popup.addEventListener("keydown", pressKey);
popup.querySelector(".close").addEventListener("click", () => popup.close());
popup.addEventListener("click", event => {
  if (event.target === popup) popup.close();
});
// Without its frame the deck stops.
popup.addEventListener("close", () => frame.remove());
