const dialog = document.querySelector('#selected-video');
const title = document.querySelector('#selected-video-title');
const media = dialog.querySelector('.selected-video-media');
const playbackNote = dialog.querySelector('.gallery-playback-note');
const external = dialog.querySelector('.selected-video-link');
const closeButton = dialog.querySelector('.gallery-close');
let opener;
let scrollPosition;

function stopSelectedVideo() {
  const video = media.querySelector('video');
  if (!video) return;
  video.pause();
  video.removeAttribute('src');
  video.load();
}

function closeSelectedVideo() {
  stopSelectedVideo();
  media.replaceChildren();
  dialog.close();
}

if (typeof dialog.showModal === 'function') {
  for (const link of document.querySelectorAll('.video-grid .video-card > a')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      scrollPosition = { left: scrollX, top: scrollY, behavior: 'instant' };
      title.textContent = link.querySelector('h3').textContent;
      external.href = link.href;

      const thumbnail = link.querySelector('.video-thumb img').cloneNode();
      thumbnail.loading = 'eager';
      // Cards may opt into playback with a supplied local video asset.
      if (link.dataset.videoSrc) {
        const source = new URL(link.dataset.videoSrc, location.href);
        if (source.origin === location.origin && /^https?:$/.test(source.protocol)) {
          const video = document.createElement('video');
          video.controls = true;
          video.playsInline = true;
          video.preload = 'none';
          video.poster = thumbnail.src;
          video.src = source.href;
          video.setAttribute('aria-label', title.textContent);
          media.replaceChildren(video);
        }
      }
      if (!media.firstElementChild && link.dataset.embed !== 'unavailable'
          && /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}$/.test(link.href)) {
        const player = document.createElement('iframe');
        player.title = title.textContent + ' on YouTube';
        player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        player.referrerPolicy = 'strict-origin-when-cross-origin';
        player.src = 'https://www.youtube.com/embed/' + new URL(link.href).pathname.slice(1)
          + '?autoplay=1&playsinline=1';
        media.replaceChildren(player);
      }
      // A loaded frame can still show a playback error. Always retain the original link.
      playbackNote.hidden = Boolean(media.firstElementChild);
      if (!playbackNote.hidden) media.append(thumbnail);
      document.dispatchEvent(new Event('brs:gallery-open'));
      dialog.showModal();
      closeButton.focus({ preventScroll: true });
    });
  }

  closeButton.addEventListener('click', closeSelectedVideo);
  external.addEventListener('click', () => {
    media.querySelector('video')?.pause();
    if (media.querySelector('iframe')) closeSelectedVideo();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeSelectedVideo();
  });
  dialog.addEventListener('close', () => {
    media.replaceChildren();
    scrollTo(scrollPosition);
    opener?.focus({ preventScroll: true });
    opener = null;
  });
}
