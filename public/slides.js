const frame = document.querySelector(".slide-page iframe");
const previous = document.querySelector("#prev");
const next = document.querySelector("#next");
const count = document.querySelectorAll(".slide-page details section").length;
let current = 1;
function syncSlide() {
  const hash = frame.contentWindow.location.hash;
  current = Number(hash.match(/^#\/(\d+)/)?.[1]) || 1;
  previous.disabled = current <= 1;
  next.disabled = current >= count;
  document.querySelector(".controls output").value = current + " מתוך " + count;
  document.querySelector("#expand").href = "/deck/" + hash;
}
function move(delta) {
  const target = current + delta;
  if (target >= 1 && target <= count) frame.contentWindow.location.replace("/deck/#/" + target);
}
function connect() {
  frame.contentWindow.addEventListener("hashchange", syncSlide);
  syncSlide();
}
frame.addEventListener("load", connect);
if (frame.contentDocument?.readyState === "complete") connect();
previous.onclick = () => move(-1);
next.onclick = () => move(1);
document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "ArrowRight") move(1);
  if (event.key === "ArrowLeft") move(-1);
});
