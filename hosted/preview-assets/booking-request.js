async function request(path, data) {
  let res;
  try {
    res = await fetch(path, data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {});
  } catch {
    throw new Error('Cannot reach the booking service. Please try again.');
  }
  const result = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(result.error || 'Couldn’t load booking data. Please try again.');
  return result;
}
