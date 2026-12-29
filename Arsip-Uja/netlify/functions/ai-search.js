export default async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ summary: 'GEMINI_API_KEY belum kebaca di Netlify.', matches: [] }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { query = '', items = [] } = await req.json();
    const compact = items.slice(0, 40).map(({ id, title, category, tags, note, aiSummary }) => ({
      id, title, category, tags, note, aiSummary
    }));

    const prompt = `Kamu adalah teman kurator desain untuk arsip umemo.
Brief pengguna: "${query}"
Daftar arsip (JSON): ${JSON.stringify(compact)}

Tugas:
1. Pilih item yang relevan secara langsung MAUPUN lewat makna/sinonim lintas bahasa (misal "kaca" nyambung ke "glass block", "glazing", atau pencahayaan alami).
2. Tulis "summary" 1-2 kalimat bahasa Indonesia santai sehari-hari (tanpa istilah teknis).
3. Untuk tiap item di "matches", tulis "reason" 1 kalimat santai yang jelas kenapa kartu ini nyambung.
4. Balas HANYA JSON valid:
{"summary":"...","matches":[{"id":"...","reason":"..."}]}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );

    const data = await res.json();
    if (!res.ok) {
      return new Response(
        JSON.stringify({ summary: `Error Gemini: ${data?.error?.message || res.status}`, matches: [] }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = text.replace(/```json|```/gi, '').trim();
    const parsed = JSON.parse(cleaned);

    return new Response(
      JSON.stringify({
        summary: parsed?.summary || '',
        matches: Array.isArray(parsed?.matches) ? parsed.matches : []
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ summary: `Error fungsi: ${err?.message || String(err)}`, matches: [] }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }
};
