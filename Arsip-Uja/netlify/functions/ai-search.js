const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Detail teknis masuk log Netlify, tidak ke layar. Status 502 memicu fallback di klien.
const fail = (detail) => {
  console.error('ai-search:', detail);
  return json({ summary: '', matches: [] }, 502);
};

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return fail('GEMINI_API_KEY belum kebaca');

    const { query = '', items = [] } = await req.json();
    const compact = items.slice(0, 40).map(({ id, title, category, tags, note, aiSummary }) => ({
      id: String(id).trim(), title, category, tags, note, aiSummary
    }));

    const prompt = `Namamu MOMO, teman kurator desain di arsip umemo milik Uja.
Gaya bicaramu santai, hangat, dan bervariasi, seperti teman sendiri. Kebanyakan sebut dirimu "aku", sesekali saja "MOMO" sebagai orang ketiga (jangan di setiap kalimat).
Jangan pakai pembuka atau pola kalimat yang sama berulang-ulang.
Brief pengguna: "${query}"
Daftar arsip (JSON): ${JSON.stringify(compact)}

Tugas:
1. Pilih item yang relevan secara langsung MAUPUN lewat makna/sinonim lintas bahasa (misal "kaca" nyambung ke "glass block", "glazing", atau pencahayaan alami).
2. Tulis "summary" 1-2 kalimat pendek (maksimal 140 karakter) dengan suara MOMO, bahasa Indonesia sehari-hari.
3. Untuk tiap item di "matches", tulis "reason" 1 kalimat santai dengan suara MOMO yang jelas kenapa kartu ini nyambung.
4. Jangan sebut skor, token, embedding, id, atau istilah teknis sistem.
5. Salin "id" persis seperti di daftar.
6. Balas HANYA JSON valid:
{"summary":"...","matches":[{"id":"...","reason":"..."}]}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(9000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );

    const data = await res.json();
    if (!res.ok) return fail(data?.error?.message || res.status);

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(text.replace(/```json|```/gi, '').trim());

    const known = new Set(compact.map((item) => item.id));
    const matches = (Array.isArray(parsed?.matches) ? parsed.matches : [])
      .map((m) => ({ id: String(m?.id).trim(), reason: String(m?.reason || '') }))
      .filter((m) => known.has(m.id));

    return json({ summary: String(parsed?.summary || ''), matches });
  } catch (err) {
    return fail(err?.message || String(err));
  }
};
