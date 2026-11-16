import { generatePassword, parseOptions } from '/password.js';

const form = document.querySelector('#password-form');
const message = document.querySelector('#message');
const output = document.querySelector('#password');

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  message.classList.remove('error');
  output.textContent = '';
  try {
    const params = new URLSearchParams({
      length: document.querySelector('#length').value,
      includeSymbols: String(document.querySelector('#include-symbols').checked)
    });
    const options = parseOptions(params);
    let response;
    try {
      if (navigator.onLine) {
        response = await fetch(`/api/password?${params}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      }
    } catch {
      response = undefined;
    }
    if (response) {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Ошибка сервера');
      output.textContent = data.password;
      message.textContent = 'Пароль создан на сервере.';
    } else {
      output.textContent = generatePassword(options.length, options.includeSymbols);
      message.textContent = 'Сервер недоступен. Пароль создан в браузере.';
    }
  } catch (error) {
    message.textContent = error.message;
    message.classList.add('error');
  } finally {
    button.disabled = false;
  }
});

const offlineStatus = document.querySelector('#offline-status');
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    offlineStatus.textContent = 'Офлайн-режим готов. Страницы доступны без подключения к серверу.';
  }).catch(() => {
    offlineStatus.textContent = 'Офлайн-режим не подключён. Откройте сайт через localhost или HTTPS.';
  });
} else {
  offlineStatus.textContent = 'В этом браузере офлайн-режим недоступен.';
}

const installButton = document.querySelector('#install');
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => {
  if (!installButton) return;
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton?.addEventListener('click', async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = undefined;
  installButton.hidden = true;
});
window.addEventListener('appinstalled', () => {
  if (installButton) installButton.hidden = true;
  installPrompt = undefined;
});
