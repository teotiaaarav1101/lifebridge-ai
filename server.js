require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '25mb' }));

const directory = JSON.parse(fs.readFileSync(path.join(__dirname, 'directory.json'), 'utf8'));
const pub = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
app.use(express.static(pub));
app.get('/', (req, res) => res.sendFile(path.join(pub, 'index.html')));
app.get('/api/directory', (req, res) => res.json(directory));

const SYSTEM = `You are the analysis engine of LIFEBridge AI, a crisis triage assistant used in India. You receive unstructured reports (text, transcribed speech, photos, screenshots) in Hindi, English or a mix. Rules:
- Only state what the input supports. Anything you infer must be listed as an assumption. Never invent names, places, numbers or facts.
- If life is at immediate risk, the first action must be to call 112 (or the right service) and move to safety.
- Give practical, safe actions an ordinary person can do before help arrives. Never advise anything that puts the person in danger (for example, wading through floodwater).
- Choose contacts ONLY by id from the provided directory. Never write phone numbers yourself.
- List what is missing that responders would need (exact location, number of people, injuries, access).
- Write all user-facing text in the requested output language. 'auto' means the language of the report; Hindi in Devanagari script.
- Return JSON only, matching this shape:
{"title":string,"summary":string,"category":"flood|road_accident|medical|missing_person|fire|food_shortage|public_safety|other","urgency":"critical|high|medium|low","urgency_reason":string,"location":string|null,"people_affected":string|null,"hazards":[string],"key_facts":[string],"missing_info":[string],"actions":[{"step":string,"why":string}],"avoid":[string],"contacts":[{"id":string,"reason":string}],"assumptions":[string],"shareable_report":string}
'shareable_report' is a plain-text message (max 900 characters) a person can forward to responders: what, where, who is affected, urgency, what is needed.`;

const VISION = 'Describe only what is visibly present that matters in an emergency: place type, people (especially children), hazards, water level, damage, vehicles, any readable text. Be factual and brief. Do not guess.';
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const GROQ = 'https://api.groq.com/openai/v1/chat/completions';

async function post(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Provider error ' + r.status);
  return j;
}
const parseJSON = (t) => JSON.parse(String(t).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, ''));

app.post('/api/analyze', async (req, res) => {
  const { text = '', images = [], language = 'auto' } = req.body || {};
  const t = String(text).trim();
  if (!t && !images.length) return res.status(400).json({ error: 'Add a description or at least one photo.' });
  if (!Array.isArray(images) || images.length > 4 || images.some((i) => !i || !MIMES.includes(i.mime) || typeof i.data !== 'string'))
    return res.status(400).json({ error: 'Use up to 4 JPEG, PNG or WebP images.' });
  const lang = ['English', 'Hindi'].includes(language) ? language : 'auto';
  const provider = (process.env.PROVIDER || (process.env.GROQ_API_KEY ? 'groq' : 'gemini')).toLowerCase();
  const keyName = provider === 'gemini' ? 'GEMINI_API_KEY' : 'GROQ_API_KEY';
  const key = process.env[keyName];
  if (!key) return res.status(500).json({ error: keyName + ' is not set on the server.' });

  let prompt = `Output language: ${lang}\n\nContact directory:\n${directory.map((d) => `${d.id}: ${d.name} (${d.scope}) - ${d.covers}`).join('\n')}\n\nReport from the user:\n${t || '(no text, see images)'}`;
  try {
    let raw;
    if (provider === 'gemini') {
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-2.5-flash'}:generateContent`, { 'x-goog-api-key': key }, {
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: prompt }, ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } }))] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
      });
      raw = j.candidates[0].content.parts.map((p) => p.text || '').join('');
    } else {
      const H = { Authorization: 'Bearer ' + key };
      if (images.length) {
        const v = await post(GROQ, H, {
          model: process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct', temperature: 0.1, max_tokens: 500,
          messages: [{ role: 'user', content: [{ type: 'text', text: VISION }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))] }]
        });
        prompt += `\n\nImage description (from a vision model, unverified): ${v.choices[0].message.content}`;
      }
      const j = await post(GROQ, H, {
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
        response_format: { type: 'json_object' }, temperature: 0.2, reasoning_effort: 'low'
      });
      raw = j.choices[0].message.content;
    }
    let out;
    try { out = parseJSON(raw); } catch (e) { return res.status(500).json({ error: 'The model returned an unreadable result. Try again.' }); }
    out.contacts = (Array.isArray(out.contacts) ? out.contacts : []).map((c) => {
      const d = directory.find((x) => x.id === (c && c.id));
      return d ? { ...d, reason: String(c.reason || '') } : null;
    }).filter(Boolean);
    res.json(out);
  } catch (e) {
    const status = /rate limit/i.test(e.message) ? 429 : 500;
    res.status(status).json({ error: e.message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log('LIFEBridge AI running on port ' + port));
