import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLanguageHint,
  validateTranslationInput,
  resolveTargetLanguages,
  isPunctuationOnly,
  parseRubySegmentString,
  parseTaggedStreamResponse,
  MAX_INPUT_CHARS,
} from './translatorLogic';

test('detectLanguageHint accurately identifies Chinese, Vietnamese, and English', () => {
  assert.equal(detectLanguageHint('你好，最近怎么样？'), 'zh');
  assert.equal(detectLanguageHint('Hôm nay trời mát quá đi mất'), 'vi');
  assert.equal(detectLanguageHint('How is your afternoon going?'), 'en');
  assert.equal(detectLanguageHint('   '), null);
});

test('validateTranslationInput rejects empty and over-limit inputs cleanly', () => {
  const emptyRes = validateTranslationInput('   \n  ');
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.error);

  const longText = 'a'.repeat(MAX_INPUT_CHARS + 1);
  const longRes = validateTranslationInput(longText);
  assert.equal(longRes.valid, false);
  assert.ok(longRes.error?.includes('3.000'));

  const okRes = validateTranslationInput('  Xin chào  ');
  assert.equal(okRes.valid, true);
  assert.equal(okRes.normalizedText, 'Xin chào');
});

test('resolveTargetLanguages returns both remaining languages in all mode and excludes source', () => {
  assert.deepEqual(resolveTargetLanguages('vi', 'all'), ['zh', 'en']);
  assert.deepEqual(resolveTargetLanguages('zh', 'all'), ['en', 'vi']);
  assert.deepEqual(resolveTargetLanguages('en', 'zh'), ['zh']);
  assert.deepEqual(resolveTargetLanguages('vi', 'vi'), ['zh', 'en']);
});

test('isPunctuationOnly identifies Chinese and Latin punctuation', () => {
  assert.equal(isPunctuationOnly('，。？！'), true);
  assert.equal(isPunctuationOnly('... !'), true);
  assert.equal(isPunctuationOnly('你好'), false);
});

test('parseRubySegmentString splits word|pinyin|meaning and clears punctuation pinyin', () => {
  const segments = parseRubySegmentString('今天|Jīntiān|hôm nay; ，||; 真好|zhēn hǎo|thật đẹp');
  assert.equal(segments.length, 3);
  assert.equal(segments[0].hanzi, '今天');
  assert.equal(segments[0].pinyin, 'Jīntiān');
  assert.equal(segments[0].meaning, 'hôm nay');
  assert.equal(segments[1].hanzi, '，');
  assert.equal(segments[1].pinyin, '');
  assert.equal(segments[1].meaning, undefined);
});

test('parseTaggedStreamResponse progressively parses partial and complete tagged streams', () => {
  const partialRaw = `SRC: vi
ZH: 今天好凉快啊，晚上去吃火锅`;

  const partialRes = parseTaggedStreamResponse(partialRaw, {
    id: 's1',
    sourceText: 'Hôm nay mát quá',
    fallbackSourceLanguage: 'vi',
    targetMode: 'all',
    register: 'casual',
    chineseScript: 'simplified',
    createdAt: 1000,
  });

  assert.equal(partialRes.sourceLanguage, 'vi');
  assert.equal(partialRes.translations.length, 1);
  assert.equal(partialRes.translations[0].language, 'zh');
  assert.equal(partialRes.translations[0].text, '今天好凉快啊，晚上去吃火锅');

  const fullRaw = `SRC: vi
ZH: 今天好凉快啊，晚上去吃火锅吧？
ZH_PY: Jīntiān hǎo liángkuai a, wǎnshang qù chī huǒguō ba?
ZH_RUBY: 今天|Jīntiān|hôm nay; 好|hǎo|quá; 凉快|liángkuai|mát; ，||; 吧|ba|nhé; ？||
ZH_NOTE: Cách rủ bạn bè tự nhiên.
ZH_ALT: 今天真凉快 | Jīntiān zhēn liángkuai | Nhẹ nhàng hơn ;; 今晚吃火锅吧 | Jīnwǎn chī huǒguō ba | Ngắn gọn hơn
EN: It's so cool today—wanna grab hotpot tonight?
EN_NOTE: Thân mật, tự nhiên.
EN_ALT: How about hotpot tonight? | Gọn gàng ;; Let's do hotpot tonight! | Hào hứng`;

  const fullRes = parseTaggedStreamResponse(fullRaw, {
    id: 's2',
    sourceText: 'Hôm nay mát quá',
    fallbackSourceLanguage: 'vi',
    targetMode: 'all',
    register: 'casual',
    chineseScript: 'simplified',
    createdAt: 2000,
  });

  assert.equal(fullRes.translations.length, 2);
  assert.equal(fullRes.translations[0].pinyin, 'Jīntiān hǎo liángkuai a, wǎnshang qù chī huǒguō ba?');
  assert.equal(fullRes.translations[0].rubySegments?.length, 6);
  assert.equal(fullRes.translations[0].rubySegments?.[3].pinyin, '');
  assert.equal(fullRes.translations[0].alternatives.length, 2);
  assert.equal(fullRes.translations[1].language, 'en');
  assert.equal(fullRes.translations[1].alternatives.length, 2);
});
