import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTaggedPrompt,
  formatGeminiError,
  MISSING_API_KEY_ERROR,
} from './gemini';
import { POST as translatePost } from '../translate/stream';
import { POST as ttsPost } from '../tts';

test('buildTaggedPrompt includes Traditional Chinese label and targets', () => {
  const { systemInstruction, userPrompt } = buildTaggedPrompt({
    normalizedText: 'Xin chào',
    sourceOption: 'vi',
    targetMode: 'all',
    register: 'formal',
    chineseScript: 'traditional',
    targets: ['zh', 'en'],
  });

  assert.match(systemInstruction, /Traditional Chinese \(繁體中文\)/);
  assert.match(systemInstruction, /ZH \(Chinese \(Tiếng Trung\)\)/);
  assert.match(systemInstruction, /EN \(English \(Tiếng Anh\)\)/);
  assert.match(systemInstruction, /Trang trọng/);
  assert.match(userPrompt, /Source preference: vi/);
  assert.match(userPrompt, /Xin chào/);
});

test('formatGeminiError maps 403/400/429 and unknown errors cleanly', () => {
  const err403 = formatGeminiError({ status: 403, message: 'Forbidden' });
  assert.equal(err403.status, 403);
  assert.match(err403.message, /GEMINI_API_KEY/);

  const err429 = formatGeminiError({ status: 429, message: 'Quota' });
  assert.equal(err429.status, 429);
  assert.match(err429.message, /nhiều yêu cầu/);

  const err500 = formatGeminiError(new Error('Upstream boom'));
  assert.equal(err500.status, 500);
  assert.equal(err500.message, 'Upstream boom');
});

test('translate POST returns 500 when GEMINI_API_KEY is missing', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const req = new Request('http://localhost/api/translate/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello' }),
    });
    const res = await translatePost(req);
    assert.equal(res.status, 500);
    const data = (await res.json()) as { error?: string };
    assert.equal(data.error, MISSING_API_KEY_ERROR);
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test('translate POST validates malformed JSON and empty text', async () => {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  try {
    const badJsonReq = new Request('http://localhost/api/translate/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    const badJsonRes = await translatePost(badJsonReq);
    assert.equal(badJsonRes.status, 400);

    const emptyReq = new Request('http://localhost/api/translate/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ' }),
    });
    const emptyRes = await translatePost(emptyReq);
    assert.equal(emptyRes.status, 400);
    const emptyData = (await emptyRes.json()) as { error?: string };
    assert.match(emptyData.error ?? '', /Vui lòng nhập nội dung/);
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    else delete process.env.GEMINI_API_KEY;
  }
});

test('tts POST validates missing API key, bad JSON, and empty text', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const missingKeyReq = new Request('http://localhost/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', language: 'en' }),
    });
    const missingKeyRes = await ttsPost(missingKeyReq);
    assert.equal(missingKeyRes.status, 500);

    process.env.GEMINI_API_KEY = 'test-key';

    const badJsonReq = new Request('http://localhost/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad',
    });
    const badJsonRes = await ttsPost(badJsonReq);
    assert.equal(badJsonRes.status, 400);

    const emptyReq = new Request('http://localhost/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '  ', language: 'vi' }),
    });
    const emptyRes = await ttsPost(emptyReq);
    assert.equal(emptyRes.status, 400);
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    else delete process.env.GEMINI_API_KEY;
  }
});
