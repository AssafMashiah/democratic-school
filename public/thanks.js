const returnLink = document.querySelector("#school-return");
const countdown = document.querySelector("#return-countdown");
document.querySelector("#return-note").hidden = false;
countdown.hidden = false;

const deadline = Date.now() + 10_000;
const timer = window.setInterval(() => {
  const remaining = Math.ceil((deadline - Date.now()) / 1000);
  if (remaining <= 0) {
    window.clearInterval(timer);
    window.location.replace(returnLink.href);
    return;
  }
  countdown.textContent = "(" + remaining + ")";
}, 1000);
