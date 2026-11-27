import assert from 'node:assert/strict';
import test from 'node:test';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTs } from './_ts-module.mjs';

test('o QR padrão identifica o canal e a página liga para o histórico existente', async () => {
  const url = 'https://example.invalid/ficha/loja-qa';
  const encoded = [];
  const nothing = () => null;
  const { default: Promotion } = loadTs('src/app/loja/divulgacao/page.tsx', {
    'react/jsx-runtime': jsxRuntime, 'next/image': { default: nothing }, 'next/link': { default: 'a' },
    qrcode: { default: { async toString(value) { encoded.push(value); return '<svg></svg>'; } } },
    'lucide-react': new Proxy({}, { get: () => nothing }),
    '@/components/confirm-action': { ConfirmAction: nothing }, '@/components/pending-submit': { PendingSubmit: nothing },
    '@/components/copy-button': { CopyButton: nothing }, '@/components/billing/print-carnet-button': { PrintCarnetButton: nothing },
    './story-maker': { StoryMaker: nothing }, './share-button': { ShareLinkButton: nothing }, './origin-link': { OriginLink: nothing },
    '@/lib/store/context': { requireStore: async () => ({ storeId: 'unit-qa', storeName: 'Loja QA', membership: { role: 'store_staff' }, client: {
      from: () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { slug: 'loja-qa' } }; } }),
    } }) },
    '@/lib/store/public-link': { publicStoreLink: () => url }, '@/lib/store/permissions': { storeCan: (_member, cap) => cap === 'propostas_ler' },
  });
  const html = renderToStaticMarkup(await Promotion({ searchParams: Promise.resolve({}) }));
  assert.deepEqual(encoded, [`${url}?ref=qr`]);
  assert.match(html, /href="\/loja\/fichas\?visitas=1#visitas"/);
  assert.match(html, /ref%3Dwhatsapp/);
  assert.match(html, /href="https:\/\/example\.invalid\/ficha\/loja-qa"/);
});
