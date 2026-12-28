(() => {
  const page = document.body;
  if (page.dataset.scrollMotion !== 'on') return;

  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const targets = [...document.querySelectorAll('[data-scroll-shift]')].map(element => ({
    element,
    distance: Number(element.dataset.scrollShift),
    offset: 0
  }));
  let frame = 0;

  function update() {
    frame = 0;
    const middle = innerHeight / 2;
    const range = Math.max(1, innerHeight * .42);
    const enabled = !preference.matches && page.dataset.scrollMotion === 'on';
    const offsets = targets.map(({ element, distance, offset }) => {
      if (!enabled) return 0;
      const bounds = element.getBoundingClientRect();
      const center = bounds.top + bounds.height / 2 - offset;
      const progress = Math.max(-1, Math.min(1, (center - middle) / range));
      return Math.round(progress * distance * (innerWidth <= 680 ? .65 : 1) * 100) / 100;
    });
    targets.forEach((target, index) => {
      target.offset = offsets[index];
      target.element.style.setProperty('--scroll-shift', `${target.offset}px`);
    });
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  addEventListener('load', schedule);
  preference.addEventListener('change', schedule);
  new MutationObserver(schedule).observe(page, { attributeFilter: ['data-scroll-motion'] });
  schedule();
})();
