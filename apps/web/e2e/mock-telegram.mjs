// Minimal local stand-in for the Telegram Bot API, used only by the E2E suite.
import { createServer } from 'node:http';

const messages = [];
const port = Number(process.env.MOCK_TELEGRAM_PORT ?? 3199);

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/__messages') return send(200, messages);
  if (req.method === 'GET' && req.url === '/__health') return send(200, { ok: true });
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const method = req.url?.split('/').pop();
  if (method === 'getMe') return send(200, { ok: true, result: { id: 1, username: 'mock_bot' } });
  if (method === 'getUpdates') {
    // The bot was just added to a supergroup.
    return send(200, {
      ok: true,
      result: [
        {
          update_id: 1,
          my_chat_member: { chat: { id: -1001234567890, title: 'گروه سفر', type: 'supergroup' } },
        },
      ],
    });
  }
  if (method === 'sendMessage') {
    const body = JSON.parse(raw || '{}');
    messages.push({
      chatId: String(body.chat_id),
      text: body.text,
      parseMode: body.parse_mode,
      buttons: body.reply_markup?.inline_keyboard ?? null,
    });
    return send(200, { ok: true, result: { message_id: messages.length } });
  }
  send(404, { ok: false, error_code: 404, description: 'Not Found' });
}).listen(port, '127.0.0.1');
