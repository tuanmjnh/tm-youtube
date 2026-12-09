export async function loadHls() {
  const mod = await import('hls.js');
  return mod.default;
}
