// JuanKini Bridge Server
// Telegram ↔ Claude ↔ Chrome Extension
// Deploy en Render.com gratis

import express from 'express';
import fetch from 'node-fetch';

const app = express();
app.use(express.json());

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const ANTHROPIC_KEY  = process.env.ANTHROPIC_KEY;
const CHAT_ID        = process.env.CHAT_ID;
const PORT           = process.env.PORT || 3000;
const TELEGRAM_API   = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

// ─── Estado en memoria ────────────────────────────────────────────
// Guarda las últimas respuestas enviadas desde el navegador
// para que el bot pueda iterar sobre ellas
let lastBrowserContext = {
  question: '',
  answer: '',
  url: '',
  title: '',
  timestamp: null
};

// Cola de mensajes pendientes para la extensión (polling)
const pendingForExtension = [];

// ─── Webhook de Telegram ──────────────────────────────────────────
app.post('/webhook', async (req, res) => {
  res.sendStatus(200); // Responde rápido a Telegram

  const msg = req.body?.message;
  if (!msg || String(msg.chat.id) !== String(CHAT_ID)) return;

  const userText = msg.text?.trim();
  if (!userText) return;

  // Comandos especiales
  if (userText === '/start' || userText === '/ayuda') {
    await sendTelegram(`👋 *JuanKini Bot activo*\n\nPuedes:\n- Escribirme cualquier pregunta y Claude responde\n- Si enviaste algo desde el navegador, puedo iterar sobre esa respuesta\n- /contexto — ver qué tienes guardado del navegador\n- /limpiar — borrar el contexto guardado`);
    return;
  }

  if (userText === '/contexto') {
    if (!lastBrowserContext.answer) {
      await sendTelegram('📭 No hay contexto guardado desde el navegador aún.');
    } else {
      const age = lastBrowserContext.timestamp
        ? `_Hace ${Math.round((Date.now() - lastBrowserContext.timestamp) / 60000)} min_`
        : '';
      await sendTelegram(`📌 *Último contexto del navegador:*\n${age}\n\n❓ ${lastBrowserContext.question || '(sin pregunta)'}\n\n🤖 ${lastBrowserContext.answer.slice(0, 400)}...`);
    }
    return;
  }

  if (userText === '/limpiar') {
    lastBrowserContext = { question: '', answer: '', url: '', title: '', timestamp: null };
    await sendTelegram('🗑️ Contexto borrado.');
    return;
  }

  // Indicador de escritura
  await fetch(`${TELEGRAM_API}/sendChatAction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: CHAT_ID, action: 'typing' })
  });

  // Construir prompt — si hay contexto del navegador, iterar sobre él
  let systemPrompt = 'Eres JuanKini, un asistente inteligente accesible desde Telegram. Responde siempre en español, de forma clara y directa. Usa formato Markdown de Telegram: *negrita*, _cursiva_, `código`. Sé conciso pero completo.';
  let userPrompt = userText;

  if (lastBrowserContext.answer) {
    const age = lastBrowserContext.timestamp
      ? Math.round((Date.now() - lastBrowserContext.timestamp) / 60000)
      : null;
    const fresh = !age || age < 60; // contexto válido por 60 min

    if (fresh) {
      systemPrompt += `\n\nEl usuario tiene este contexto reciente de su navegador (hace ${age || 0} min):\nPágina: "${lastBrowserContext.title}"\nPregunta previa: "${lastBrowserContext.question}"\nRespuesta previa de Claude: "${lastBrowserContext.answer.slice(0, 1500)}"`;
      userPrompt = `Basándote en la respuesta anterior de Claude, ${userText}`;
    }
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });

    const data = await response.json();
    const reply = data.content?.[0]?.text || 'Sin respuesta';

    // Enviar respuesta a Telegram (dividir si es muy larga)
    const chunks = splitMessage(reply, 4000);
    for (const chunk of chunks) {
      await sendTelegram(chunk, true);
    }

    // Guardar en cola para que la extensión la pueda mostrar
    pendingForExtension.push({
      id: Date.now(),
      from: 'telegram',
      question: userText,
      answer: reply,
      timestamp: Date.now()
    });

    // Máximo 20 mensajes en cola
    if (pendingForExtension.length > 20) pendingForExtension.shift();

  } catch (e) {
    console.error('Claude error:', e);
    await sendTelegram(`❌ Error al consultar Claude: ${e.message}`);
  }
});

// ─── Endpoint para la extensión: recibe contexto del navegador ────
app.post('/context', async (req, res) => {
  const { question, answer, url, title } = req.body;
  if (!answer) return res.json({ ok: false, error: 'No answer provided' });

  lastBrowserContext = { question, answer, url, title, timestamp: Date.now() };

  // Notificar al usuario en Telegram
  const preview = answer.slice(0, 200);
  const pageInfo = title ? `📄 *${escMd(title)}*\n` : '';
  await sendTelegram(
    `${pageInfo}💻 *Contexto recibido del navegador*\n\n❓ _${escMd(question || 'Sin pregunta')}_\n\n🤖 ${escMd(preview)}${answer.length > 200 ? '...' : ''}\n\n_Ahora puedes preguntarme sobre esto desde Telegram_`,
    true
  );

  res.json({ ok: true });
});

// ─── Polling: la extensión pregunta si hay mensajes nuevos ────────
app.get('/poll', (req, res) => {
  const since = parseInt(req.query.since || '0');
  const msgs = pendingForExtension.filter(m => m.id > since);
  res.json({ messages: msgs });
});

// ─── Health check ─────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    bot: '@JuanKiniBot',
    hasContext: !!lastBrowserContext.answer,
    pending: pendingForExtension.length
  });
});

// ─── Setup webhook de Telegram ────────────────────────────────────
app.get('/setup', async (req, res) => {
  const serverUrl = req.query.url;
  if (!serverUrl) return res.json({ error: 'Pasa ?url=https://tu-servidor.onrender.com' });

  const r = await fetch(`${TELEGRAM_API}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `${serverUrl}/webhook` })
  });
  const data = await r.json();
  res.json(data);
});

// ─── Helpers ──────────────────────────────────────────────────────
async function sendTelegram(text, markdown = false) {
  const body = {
    chat_id: CHAT_ID,
    text,
    disable_web_page_preview: true
  };
  if (markdown) body.parse_mode = 'Markdown';

  const r = await fetch(`${TELEGRAM_API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  // Si falla por markdown, reintenta sin formato
  if (!r.ok && markdown) {
    await fetch(`${TELEGRAM_API}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT_ID, text: text.replace(/[*_`[\]]/g, ''), disable_web_page_preview: true })
    });
  }
}

function escMd(str) {
  return (str || '').replace(/[_*[\]()~`>#+=|{}.!]/g, '\\$&');
}

function splitMessage(text, maxLen) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + maxLen));
    i += maxLen;
  }
  return chunks;
}

app.listen(PORT, () => console.log(`JuanKini server on port ${PORT}`));
