const learning = document.querySelector(".learning");
const gsap = window.gsap;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

if (learning && gsap && "IntersectionObserver" in window && !reducedMotion.matches) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (reducedMotion.matches) return;
    gsap.fromTo(
      learning.querySelectorAll(".learning-intro, .topics article"),
      { opacity: 0.25, y: 18 },
      { opacity: 1, y: 0, duration: 0.5, stagger: 0.07, ease: "power2.out", clearProps: "opacity,transform" },
    );
  }, { rootMargin: "0px 0px -8% 0px" });
  observer.observe(learning);
}
