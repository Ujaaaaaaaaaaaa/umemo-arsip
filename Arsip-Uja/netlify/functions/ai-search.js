const cosine = (a = [], b = []) => {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
};

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ error: 'Missing GEMINI_API_KEY' }), { status: 500 });

  const { query, items = [] } = await req.json();

  let candidates = items;
  if (items.length > 40) {
    const qEmbRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'models/text-embedding-004', content: { parts: [{ text: query }] } })
      }
    );
    const qEmb = (await qEmbRes.json())?.embedding?.values || [];
    candidates = items
      .map((it) => ({ ...it, _score: cosine(qEmb, it.embedding) }))
      .sort((a, b) => b._score - a._score)
      .slice(0, 40);
  }

  const compact = candidates.map(({ id, title, category, tags, note, aiSummary }) => ({
    id, title, category, tags, note, aiSummary
  }));

  const rerankRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `Kamu adalah kurator desain arsitektur dan referensi kreatif untuk web app umemo.
Brief pengguna: "${query}"
Daftar arsip (JSON): ${JSON.stringify(compact)}

Tugas:
1. Pilih item yang relevan secara langsung MAUPUN tidak terduga (lintas gaya/istilah) menggunakan pengetahuan desainmu sendiri.
2. Untuk setiap item yang dipilih, tulis alasan singkat (1 kalimat bahasa Indonesia) mengapa item ini cocok dengan brief pengguna.
3. Balas HANYA JSON valid dengan format:
{"summary":"1 kalimat ringkasan temuan","matches":[{"id":"...","reason":"..."}]}`
          }]
        }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    }
  );
  const raw = (await rerankRes.json())?.candidates?.[0]?.content?.parts?.[0]?.text || '{"summary":"","matches":[]}';

  return new Response(raw, { headers: { 'Content-Type': 'application/json' } });
};