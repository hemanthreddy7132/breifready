import http from 'node:http';
import { runServerExtraction } from '../api/extract.js';

const PORT = Number(process.env.AI_PROXY_PORT || 8787);

const server = http.createServer(async (req, res) => {
  if (req.url !== '/api/extract') {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  try {
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const parsed = rawBody ? JSON.parse(rawBody) : {};
    const result = await runServerExtraction(parsed.text || '');
    res.writeHead(result.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result.body));
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err?.message || 'Invalid JSON request body', proposals: [] }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[BriefReady AI Proxy] Listening on http://127.0.0.1:${PORT}/api/extract`);
});
