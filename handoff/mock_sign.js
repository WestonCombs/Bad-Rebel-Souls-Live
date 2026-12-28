const marker = document.querySelector('#demo-marker');
if (marker) marker.addEventListener('click', async () => {
  marker.disabled = true;
  const error = document.querySelector('#marker-error');
  error.textContent = '';
  try {
    const result = await fetch(location.pathname, {method:'POST', cache:'no-store'});
    if (!result.ok) throw new Error('The demo marker could not be recorded. Refresh and try again.');
    location.reload();
  } catch (err) {
    error.textContent = err.message;
    marker.disabled = false;
  }
});
