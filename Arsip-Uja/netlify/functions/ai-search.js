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

function parseJsonLoose(text = '') {
  const cleaned = String(text).replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try { return JSON.parse(match[0]); } catch { return null; }
  }
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ summary: 'API key Gemini belum terbaca di server.', matches: [] }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const { query = '', items = [] } = await req.json();

  let candidates = items;
  if (items.length > 40) {
    const qEmbRes = await fetch(
      `[https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=$){apiKey}`,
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

  const prompt = `Kamu adalah teman kurator desain untuk arsip umemo milik Uja.
Brief pengguna: "${query}"
Daftar arsip (JSON): ${JSON.stringify(compact)}

Tugas:
1. Pilih item yang relevan secara langsung MAUPUN lewat makna/sinonim lintas bahasa (misal "kaca" nyambung ke "glass block", "glazing", atau pencahayaan alami).
2. Tulis "summary" 1-2 kalimat bahasa Indonesia santai sehari-hari (tanpa istilah teknis/status kalkulasi).
3. Untuk tiap item di "matches", tulis "reason" 1 kalimat santai yang jelas kenapa kartu ini nyambung.
4. Balas HANYA JSON valid:
{"summary":"...","matches":[{"id":"...","reason":"..."}]}`;

  const rerankRes = await fetch(
    `[https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$){apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    }
  );

  const rerankJson = await rerankRes.json();
  if (!rerankRes.ok) {
    const errMsg = rerankJson?.error?.message || `Gemini error ${rerankRes.status}`;
    return new Response(JSON.stringify({ summary: `AI lagi bermasalah: ${errMsg}`, matches: [] }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const rawText = rerankJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = parseJsonLoose(rawText);
  const out = {
    summary: String(parsed?.summary || 'Ini beberapa referensi yang paling nyambung sama brief kamu.'),
    matches: Array.isArray(parsed?.matches) ? parsed.matches : []
  };

  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } });
};
