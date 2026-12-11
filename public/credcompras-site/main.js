const menuToggle = document.querySelector('.menu-toggle');
const siteNav = document.querySelector('#site-nav');

menuToggle.addEventListener('click', () => {
  const isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
  menuToggle.setAttribute('aria-expanded', String(!isOpen));
  menuToggle.setAttribute('aria-label', isOpen ? 'Abrir menu' : 'Fechar menu');
  siteNav.classList.toggle('is-open', !isOpen);
});

siteNav.addEventListener('click', (event) => {
  if (!event.target.closest('a')) return;
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', 'Abrir menu');
  siteNav.classList.remove('is-open');
});

document.querySelector('#interest-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;

  const data = new FormData(form);
  const summary = [
    'Interesse em oferecer CredCompras',
    `Nome: ${data.get('nome')}`,
    `Loja: ${data.get('loja')}`,
    `Contato: ${data.get('contato')}`,
    '',
    'Interesse: oferecer crediário parcelado ao cliente, com pagamento por boleto e acompanhamento das vendas e antecipações aprovadas no painel da loja.'
  ].join('\n');
  const file = new Blob([summary], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const download = document.createElement('a');
  download.href = url;
  download.download = 'interesse-credcompras.txt';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  document.querySelector('#form-status').textContent = 'Resumo baixado. Envie-o à equipe CredCompras pelo canal que você já utiliza.';
});
