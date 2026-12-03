const animation = window.gsap;

if (animation) {
  animation.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
    document.querySelectorAll(".form-branch").forEach((branch, index) => {
      const stem = branch.querySelector(".branch-stem");
      const leaves = branch.querySelectorAll(".branch-leaf");
      const growth = animation.timeline({ delay: index * 0.85 });
      growth.fromTo(
        stem,
        { attr: { "stroke-dasharray": "1 1", "stroke-dashoffset": 1 } },
        { attr: { "stroke-dashoffset": 0 }, duration: 7.4, ease: "none" },
        0,
      );
      growth.fromTo(
        leaves,
        { attr: { transform: "scale(0.04)" }, opacity: 0 },
        {
          attr: { transform: "scale(1)" },
          opacity: 1,
          duration: 1.3,
          ease: "power2.out",
          stagger: index => Math.floor(index / 2) * 0.55 + (index % 2) * 0.18,
        },
        0.98,
      );
      growth.to(branch, {
        rotation: 3.5,
        x: index === 0 ? 12 : -12,
        duration: 36 + index * 7,
        ease: "sine.inOut",
        transformOrigin: "18% 94%",
        repeat: -1,
        yoyo: true,
      });
    });
  });
}
