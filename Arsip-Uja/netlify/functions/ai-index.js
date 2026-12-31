const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function imageToInlineData(thumb) {
  if (!thumb) return null;
  if (thumb.startsWith('data:image/')) {
    const [meta, data] = thumb.split(',');
    const mimeType = meta.match(/data:(image\/[^;]+)/)?.[1] || 'image/jpeg';
    return data ? { mimeType, data } : null;
  }
  if (/^https?:\/\//i.test(thumb)) {
    try {
      const r = await fetch(thumb, { signal: AbortSignal.timeout(3000) });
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

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return json({ error: 'Missing GEMINI_API_KEY' }, 500);

    const { item = {} } = await req.json();
    const info = [
      `Judul: ${item.title || ''}`,
      `Kategori: ${item.category || ''}`,
      `Tag: ${(Array.isArray(item.tags) ? item.tags.join(', ') : item.tags) || ''}`,
      `Catatan brief: ${item.note || ''}`,
      `URL: ${item.url || ''}`
    ].join('\n');

    const prompt = `Analisis satu referensi desain/visual dari arsip umemo milik Uja. Balas HANYA JSON valid:
{"aiSummary":"...","momo":[{"judul":"...","alasan":"..."},{"judul":"...","alasan":"..."},{"judul":"...","alasan":"..."}]}

- aiSummary: 2-3 kalimat padat dan objektif dalam bahasa Indonesia. Kalau ada gambar, sebut elemen visual konkretnya (bentuk, proporsi, material, warna, suasana, fungsi) supaya mudah dicari.
- momo: 3 versi yang saling berbeda sudut pandang, ditulis MOMO (teman kurator yang santai, menyebut diri "aku"). Pelajari dulu judul, catatan, tag, kategori, dan gambarnya.
  - judul: headline buatanmu sendiri, maksimal 34 karakter. JANGAN menyalin judul asli, nama akun, atau embel-embel platform. Angkat idenya.
  - alasan: 1 kalimat, maksimal 80 karakter, kenapa ini layak Uja lihat lagi.
  Tanpa istilah teknis, jangan mengarang detail yang tidak ada.

${info}`;

    const parts = [{ text: prompt }];
    const image = await imageToInlineData(item.thumbnail || item.thumb || item.image || item.thumbnailUrl);
    if (image) parts.push({ inlineData: image });

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json' } })
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || res.status);

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const out = JSON.parse(text.replace(/```json|```/gi, '').trim());
    const momo = (Array.isArray(out.momo) ? out.momo : [])
      .map((m) => ({ judul: String(m?.judul || '').trim(), alasan: String(m?.alasan || '').trim() }))
      .filter((m) => m.judul && m.alasan)
      .slice(0, 3);
    return json({ aiSummary: String(out.aiSummary || '').trim(), momo });
  } catch (err) {
    console.error('ai-index:', err?.message || err);
    return json({ error: 'gagal' }, 502);
  }
};
