let version;
setInterval(async () => {
  try {
    const res = await fetch('/version', {cache:'no-store'});
    if (!res.ok) return;
    const next = await res.text();
    if (version && version !== next && !document.querySelector('dialog[open],form:focus-within')) location.reload();
    else if (!version) version = next;
  } catch {}
}, 1800);
