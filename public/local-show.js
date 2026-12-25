{
  const template = document.querySelector('#local-show');
  const empty = document.querySelector('#no-upcoming-shows');
  // The source has no end time and removes listings once the show start has passed.
  const cutoff = Date.parse(template.content.querySelector('time').dateTime);
  const listing = template.content.firstElementChild.cloneNode(true);
  empty.before(listing);
  let expiryTimer;

  function updateListing() {
    clearTimeout(expiryTimer);
    const remaining = cutoff - Date.now();
    const upcoming = remaining >= 0;
    const restoreFocus = !upcoming && listing.contains(document.activeElement);
    listing.hidden = !upcoming;
    empty.hidden = upcoming;
    if (restoreFocus) empty.querySelector('a').focus();
    if (upcoming) expiryTimer = setTimeout(updateListing, Math.min(remaining + 1, 2147483647));
  }

  updateListing();
  window.addEventListener('pageshow', updateListing);
  document.addEventListener('visibilitychange', updateListing);
}
