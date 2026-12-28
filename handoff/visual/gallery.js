const gallery = document.querySelector('.video-grid');
const galleryPanel = document.createElement('article');
galleryPanel.className = 'gallery-panel';
galleryPanel.id = 'expanded-gallery-video';
galleryPanel.hidden = true;
const carousel = gallery.closest('.video-carousel');
if (carousel) carousel.before(galleryPanel);
else gallery.prepend(galleryPanel);

let selectedLink;

function closeGalleryVideo(restoreFocus = true) {
  if (!selectedLink) return;
  const previous = selectedLink;
  selectedLink = null;
  previous.setAttribute('aria-expanded', 'false');
  galleryPanel.hidden = true;
  galleryPanel.replaceChildren();
  if (restoreFocus) {
    const visibleLink = previous.closest('article').hidden
      ? gallery.querySelector('article:not([hidden]) > a')
      : previous;
    visibleLink?.focus();
  }
}

for (const link of gallery.querySelectorAll('.video-card > a')) {
  link.setAttribute('aria-expanded', 'false');
  link.setAttribute('aria-controls', galleryPanel.id);
  link.setAttribute('aria-label', 'Expand ' + link.querySelector('h3').textContent);
  link.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (selectedLink === link) {
      closeGalleryVideo();
      return;
    }

    closeGalleryVideo(false);
    selectedLink = link;
    link.setAttribute('aria-expanded', 'true');
    document.dispatchEvent(new Event('brs:gallery-open'));

    const thumb = link.querySelector('.video-thumb').cloneNode(true);
    thumb.querySelector('.video-play').remove();
    const thumbnail = thumb.querySelector('img');
    thumbnail.loading = 'eager';

    const heading = link.querySelector('h3').cloneNode(true);
    const close = document.createElement('button');
    close.className = 'gallery-close';
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close expanded video');
    close.addEventListener('click', () => closeGalleryVideo());

    const external = document.createElement('a');
    external.className = 'btn primary text-cta';
    external.href = link.href;
    external.target = '_blank';
    external.rel = 'noopener noreferrer';
    const label = document.createElement('span');
    label.className = 'cta-label';
    label.textContent = 'Watch on YouTube';
    external.append(label);
    external.addEventListener('click', () => {
      document.dispatchEvent(new Event('brs:gallery-open'));
    });

    const title = document.createElement('div');
    title.className = 'gallery-panel-title';
    title.append(heading, close);

    const playbackNote = document.createElement('p');
    playbackNote.className = 'gallery-playback-note';
    playbackNote.textContent = 'Playback opens on YouTube.';

    galleryPanel.append(title, thumb, playbackNote, external);
    galleryPanel.hidden = false;
    close.focus({preventScroll: true});
    galleryPanel.scrollIntoView({block: 'start'});
  });
}

gallery.closest('.videos').addEventListener('keydown', event => {
  if (event.key === 'Escape' && selectedLink) {
    event.preventDefault();
    closeGalleryVideo();
  }
});
