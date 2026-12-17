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
    'react/jsx-runtime': jsxRuntime, 'next/image': { default: nothing }, '@/components/credcompras-identity': { CredComprasIdentity: nothing }, 'next/link': { default: 'a' },
    qrcode: { default: { async toString(value) { encoded.push(value); return '<svg></svg>'; } } },
    'lucide-react': new Proxy({}, { get: () => nothing }),
    '@/components/chronicle/page-header': loadTs('src/components/chronicle/page-header.tsx', { 'react/jsx-runtime': jsxRuntime }),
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

test('o credenciamento continua legível pelo responsável bloqueado sem liberar a edição do cadastro', async () => {
  let role = 'store_admin';
  const { default: Profile } = loadTs('src/app/loja/perfil/page.tsx', {
    'react/jsx-runtime': jsxRuntime,
    'next/link': { default: 'a' },
    'next/navigation': { redirect: (href) => { throw new Error(href); } },
    '@/components/chronicle/page-header': {
      SettingsHeading: ({ title, actions }) => jsxRuntime.jsxs('header', { children: [title, actions] }),
    },
    '@/lib/preview/client': { isPreviewMode: async () => false },
    '@/lib/store/context': { requireStore: async (allowBlocked) => {
      assert.equal(allowBlocked, true);
      return { blocked: true, membership: { role }, client: {
        from() { assert.fail('a tela de leitura não pode buscar os campos de edição'); },
      } };
    } },
    './onboarding-card': { StoreOnboardingCard: ({ canReadPayouts }) => {
      assert.equal(canReadPayouts, false);
      return jsxRuntime.jsx('section', { children: 'Credenciamento da unidade' });
    } },
  });
  const props = { searchParams: Promise.resolve({}) };
  const html = renderToStaticMarkup(await Profile(props));
  assert.match(html, /Credenciamento da unidade/);
  assert.match(html, /href="\/loja\/mensalidade\?bloqueado=1"/);
  assert.doesNotMatch(html, /<form/);
  role = 'store_staff';
  await assert.rejects(Profile(props), /mensalidade\?bloqueado=1/);
});
