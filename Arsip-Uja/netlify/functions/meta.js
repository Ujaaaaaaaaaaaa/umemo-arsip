const BAD_IMG = /tiktok-loading|spacer|blank|1x1/i;
const pickImg = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) && !BAD_IMG.test(u) ? u : '');

async function hit(url, ms = 3500) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { 'User-Agent': 'umemo-bot/1.0' },
  });
  if (!r.ok) throw new Error(String(r.status));
  return r;
}

export default async (req) => {
  const target = new URL(req.url).searchParams.get('url')?.trim();
  if (!target || !/^https?:\/\//i.test(target)) {
    return new Response(JSON.stringify({ error: 'invalid url' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let title = '';
  let thumb = '';

  const oembed =
    /tiktok\.com/i.test(target)
      ? `https://www.tiktok.com/oembed?url=${encodeURIComponent(target)}`
      : /(?:youtube\.com|youtu\.be)/i.test(target)
      ? `https://www.youtube.com/oembed?url=${encodeURIComponent(target)}&format=json`
      : '';

  if (oembed) {
    try {
      const d = await (await hit(oembed, 2500)).json();
      title = d.title || '';
      thumb = pickImg(d.thumbnail_url);
    } catch {}
  }

  if (!thumb) {
    const tasks = [
      hit(`https://api.microlink.io/?url=${encodeURIComponent(target)}`, 4000)
        .then((r) => r.json())
        .then((d) => ({
          title: d?.data?.title || '',
          thumb: pickImg(d?.data?.image?.url || d?.data?.logo?.url),
        })),
      hit(`https://jsonlink.io/api/extract?url=${encodeURIComponent(target)}`, 4000)
        .then((r) => r.json())
        .then((d) => ({
          title: d?.title || '',
          thumb: pickImg(d?.images?.[0]),
        })),
    ];

    const settled = await Promise.allSettled(tasks);
    for (const s of settled) {
      if (s.status !== 'fulfilled') continue;
      if (!title && s.value.title) title = s.value.title;
      if (!thumb && s.value.thumb) {
        thumb = s.value.thumb;
        break;
      }
    }
  }

  return new Response(JSON.stringify({ title, thumb }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400',
    },
  });
};