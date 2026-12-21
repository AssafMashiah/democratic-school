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

if (gsap && document.querySelector(".meadow")) {
  gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
    gsap.from(".meadow", { y: 14, rotation: -2, duration: .8, ease: "power2.out" });
    gsap.from(".hero h1 svg", { scaleX: 0, delay: .2, duration: .65, ease: "power2.out" });
    gsap.from(".rays", { scale: 0, transformOrigin: "100% 100%", delay: .45, duration: .5, ease: "back.out(2)" });
    gsap.fromTo(".kite", { x: -20, y: 12, rotation: -12 }, {
      x: 0, y: 0, rotation: 0, transformOrigin: "75% 25%",
      duration: 1.5, repeat: 2, yoyo: true, ease: "sine.inOut"
    });
  });
}
