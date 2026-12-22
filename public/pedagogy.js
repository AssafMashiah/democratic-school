// Play the drawings for a few seconds when they scroll into view.
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      // Drawings replay each time; content blocks arrive once.
      if (target.matches(".art")) target.classList.toggle("playing", isIntersecting);
      else if (isIntersecting) { target.classList.add("playing"); observer.unobserve(target); }
    }
  }, { threshold: 0.35 });
  document.querySelectorAll(".art, .model-map, .journey").forEach(block => observer.observe(block));
}
