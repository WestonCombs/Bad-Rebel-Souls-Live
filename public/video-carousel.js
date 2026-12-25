{
  const carousel = document.querySelector('.video-carousel');
  const track = carousel.querySelector('.video-grid');
  const slides = Array.from(track.children);
  const arrows = carousel.querySelectorAll('.carousel-arrow');
  const status = carousel.querySelector('.carousel-position');
  let index = 0;
  let gesture;
  let swipeTime = -Infinity;

  function showSlide(nextIndex) {
    const moveFocus = slides[index].contains(document.activeElement);
    index = (nextIndex + slides.length) % slides.length;
    slides.forEach((slide, position) => {
      slide.hidden = position !== index;
    });
    const title = slides[index].querySelector('h3').textContent;
    status.textContent = (index + 1) + ' / ' + slides.length;
    status.setAttribute('aria-label', title + ', card ' + (index + 1) + ' of ' + slides.length);
    if (moveFocus) slides[index].querySelector('a').focus({preventScroll: true});
  }

  for (const arrow of arrows) {
    arrow.hidden = false;
    arrow.addEventListener('click', () => showSlide(index + Number(arrow.dataset.slide)));
  }
  carousel.classList.add('carousel-ready');
  showSlide(0);

  carousel.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showSlide(index + (event.key === 'ArrowLeft' ? -1 : 1));
  });

  track.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    swipeTime = -Infinity;
    gesture = {id: event.pointerId, x: event.clientX, y: event.clientY};
  });

  track.addEventListener('pointercancel', () => { gesture = undefined; });
  track.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture = undefined;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    swipeTime = performance.now();
    showSlide(index + (dx < 0 ? 1 : -1));
  });

  track.addEventListener('click', event => {
    if (event.detail === 0 || performance.now() - swipeTime > 350) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
