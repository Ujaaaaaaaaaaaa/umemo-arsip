async function imageToInlineData(thumb) {
  if (!thumb) return null;
  if (thumb.startsWith('data:image/')) {
    const [meta, data] = thumb.split(',');
    const mimeType = meta.match(/data:(image\/[^;]+)/)?.[1] || 'image/jpeg';
    return data ? { mimeType, data } : null;
  }
  if (/^https?:\/\//i.test(thumb)) {
    try {
      const r = await fetch(thumb, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      const mimeType = r.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
      if (!mimeType.startsWith('image/')) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 3_500_000) return null;
      return { mimeType, data: buf.toString('base64') };
    } catch {
      return null;
    }
  }
  return null;
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ error: 'Missing GEMINI_API_KEY' }), { status: 500 });

  const { item } = await req.json();
  const textParts = [
    `Judul: ${item.title || ''}`,
    `Kategori: ${item.category || ''}`,
    `Tag: ${(Array.isArray(item.tags) ? item.tags.join(', ') : item.tags) || ''}`,
    `Catatan brief: ${item.note || ''}`,
    `URL: ${item.url || ''}`
  ].join('\n');

  const prompt = `Analisis referensi arsip desain/visual ini secara objektif.
Jika ada gambar, deskripsikan elemen visual konkretnya (bentuk, proporsi, atap, tritisan, bukaan, material, warna, suasana, fungsi).
Tulis 2-3 kalimat padat dalam bahasa Indonesia agar mudah ditemukan lewat brief lintas gaya.

${textParts}`;

  const parts = [{ text: prompt }];
  const inlineData = await imageToInlineData(item.thumb);
  if (inlineData) parts.push({ inlineData });

  const sumRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }] })
    }
  );
  const sumJson = await sumRes.json();
  const aiSummary = sumJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || textParts;

  const embRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/text-embedding-004',
        content: { parts: [{ text: `${textParts}\nDeskripsi visual & konteks: ${aiSummary}` }] }
      })
    }
  );
  const embJson = await embRes.json();
  const embedding = embJson?.embedding?.values || [];

  return new Response(JSON.stringify({ aiSummary, embedding }), {
    headers: { 'Content-Type': 'application/json' }
  });
};