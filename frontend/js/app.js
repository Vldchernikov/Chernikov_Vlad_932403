const byId = (id) => document.getElementById(id);
// В памяти страницы храним фильтр, выбранную вкладку и ответы API; долговременные данные находятся в SQLite.
const state = { today: '', timeZone: '', filter: 'all', view: 'habits', allHabits: [], visibleHabits: [], month: '', calendarId: '', busy: false, listSequence: 0, calendarSequence: 0, editingId: undefined, deleting: undefined, opener: undefined };
const habitDialog = byId('habit-dialog');
const deleteDialog = byId('delete-dialog');

// Область role=status сообщает пользователю об успехе или ошибке операции.
function showStatus(text, error = false) {
  byId('status').textContent = text;
  byId('status').classList.toggle('error', error);
}

// Дата без времени форматируется в UTC, чтобы браузерный часовой пояс не сдвинул календарный день.
function dateLabel(day, options = {}) {
  if (!day) return 'Нет отметок';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC', ...options }).format(new Date(`${day}T12:00:00Z`));
}

// Подбираем русское окончание: 1 день, 2 дня, 5 дней.
function dayEnding(number) {
  const last = number % 10;
  const pair = number % 100;
  return last === 1 && pair !== 11 ? 'день' : last >= 2 && last <= 4 && (pair < 12 || pair > 14) ? 'дня' : 'дней';
}

// Общая функция запросов показывает понятные ошибки сети и ответы API.
async function api(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000), ...options });
  } catch {
    throw new Error('Сервер недоступен. Проверьте запуск приложения и обновите данные.');
  }
  if (response.status === 204) return null;
  let data;
  try { data = await response.json(); } catch { throw new Error('Не удалось прочитать ответ сервера. Обновите данные.'); }
  if (!response.ok) {
    const error = new Error(data.error || `Ошибка запроса: HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function requestBody(name) {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) };
}

// Кнопки календаря зависят от выбранной привычки, месяца и выполняемого запроса.
function updateControls() {
  byId('previous-month').disabled = state.busy || !state.month || state.month <= '0001-01';
  byId('next-month').disabled = state.busy || !state.today || state.month >= state.today.slice(0, 7);
  byId('calendar-habit').disabled = state.busy || !state.allHabits.length;
  const selected = state.allHabits.find((habit) => String(habit.id) === state.calendarId);
  byId('calendar-check').disabled = state.busy || !selected;
  byId('calendar-check').textContent = selected?.done_today ? 'Отменить отметку за сегодня' : 'Отметить сегодня';
}

// На время записи блокируем повторные действия, чтобы не отправить их одновременно.
function setBusy(value) {
  state.busy = value;
  if (value) {
    state.listSequence += 1;
    state.calendarSequence += 1;
  }
  for (const control of document.querySelectorAll('button, input, select')) control.disabled = value;
  habitDialog.setAttribute('aria-busy', String(value));
  deleteDialog.setAttribute('aria-busy', String(value));
  if (!value) byId('habit-list').setAttribute('aria-busy', 'false');
  updateControls();
}

function makeButton(text, classes, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `button ${classes}`;
  button.textContent = text;
  button.disabled = state.busy;
  button.addEventListener('click', onClick);
  return button;
}

// Создаём карточки через DOM; пользовательские названия вставляются как текст.
function renderCards() {
  const list = byId('habit-list');
  list.replaceChildren();
  for (const habit of state.visibleHabits) {
    const card = document.createElement('article');
    card.className = `habit-card${habit.done_today ? ' is-done' : ''}`;
    const heading = document.createElement('div');
    heading.className = 'card-heading';
    const title = document.createElement('h3');
    title.textContent = habit.name;
    const streak = document.createElement('span');
    streak.className = 'streak';
    streak.textContent = `${habit.streak} ${dayEnding(habit.streak)} подряд`;
    heading.append(title, streak);
    const lastDate = document.createElement('p');
    lastDate.className = 'last-date';
    lastDate.textContent = habit.last_date ? `Последняя отметка: ${dateLabel(habit.last_date)}` : 'Пока без отметок — начните сегодня';
    const progressHeading = document.createElement('div');
    progressHeading.className = 'progress-heading';
    const progressLabel = document.createElement('span');
    progressLabel.textContent = 'За последние 7 дней';
    const progressValue = document.createElement('span');
    progressValue.textContent = `${habit.week_count} из 7`;
    progressHeading.append(progressLabel, progressValue);
    const progress = document.createElement('progress');
    progress.max = 7;
    progress.value = habit.week_count;
    progress.setAttribute('aria-label', `${habit.name}: выполнено ${habit.week_count} из 7 дней`);
    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const check = makeButton(habit.done_today ? 'Сегодня выполнено' : 'Отметить сегодня', `check-button ${habit.done_today ? 'is-done' : 'primary'}`, () => toggleToday(habit));
    check.setAttribute('aria-label', `${habit.done_today ? 'Отменить сегодняшнюю отметку' : 'Отметить выполненной сегодня'}: ${habit.name}`);
    check.setAttribute('aria-pressed', String(habit.done_today));
    const edit = makeButton('Изменить', 'subtle small', () => openHabitDialog(habit, edit));
    edit.setAttribute('aria-label', `Изменить привычку: ${habit.name}`);
    const remove = makeButton('Удалить', 'subtle small', () => openDeleteDialog(habit, remove));
    remove.setAttribute('aria-label', `Удалить привычку: ${habit.name}`);
    actions.append(check, edit, remove);
    card.append(heading, lastDate, progressHeading, progress, actions);
    list.append(card);
  }
  const noHabits = state.allHabits.length === 0;
  byId('empty').hidden = state.visibleHabits.length !== 0;
  byId('empty-title').textContent = noHabits ? 'Начните с одной привычки' : 'В этом списке пока пусто';
  byId('empty-text').textContent = noHabits ? 'Добавьте то, чему хотите уделять время каждый день. Например, чтение или зарядку.' : 'Измените фильтр или добавьте новую привычку.';
  byId('add-examples').hidden = !noHabits;
}

// Список привычек для календаря строится из того же ответа API, что и карточки.
function renderCalendarSelect() {
  const select = byId('calendar-habit');
  if (!state.allHabits.some((habit) => String(habit.id) === state.calendarId)) state.calendarId = state.allHabits.length ? String(state.allHabits[0].id) : '';
  select.replaceChildren();
  if (!state.allHabits.length) select.add(new Option('Нет привычек', ''));
  for (const habit of state.allHabits) select.add(new Option(habit.name, String(habit.id)));
  select.value = state.calendarId;
  updateControls();
}

// Номер запроса не позволяет запоздавшему ответу заменить более свежие данные.
async function refresh({ announce = false } = {}) {
  const sequence = ++state.listSequence;
  byId('habit-list').setAttribute('aria-busy', 'true');
  try {
    const allPromise = api('/api/habits');
    const filteredPromise = state.filter === 'all' ? allPromise : api(`/api/habits?filter=${state.filter}`);
    const [all, filtered] = await Promise.all([allPromise, filteredPromise]);
    if (sequence !== state.listSequence) return;
    const previousToday = state.today;
    state.today = all.today;
    state.timeZone = all.time_zone;
    state.allHabits = all.habits;
    state.visibleHabits = filtered.today === all.today ? filtered.habits : all.habits.filter((habit) => state.filter === 'all' || (state.filter === 'done' ? habit.done_today : !habit.done_today));
    if (!state.month) state.month = state.today.slice(0, 7);
    byId('today').textContent = dateLabel(state.today);
    byId('today').dateTime = state.today;
    byId('time-zone').textContent = `Часовой пояс: ${state.timeZone}`;
    byId('total').textContent = String(all.total);
    byId('completed').textContent = `${all.completed_today} / ${all.total}`;
    byId('completed-note').textContent = all.total ? 'каждая отметка имеет значение' : 'добавьте первую привычку';
    byId('best-streak').textContent = String(all.habits.reduce((best, habit) => Math.max(best, habit.streak), 0));
    renderCards();
    renderCalendarSelect();
    if (state.view === 'calendar') await loadCalendar();
    if (previousToday && previousToday !== state.today) showStatus('Наступил новый день. Отметки и серии обновлены.');
    else if (announce || !previousToday || byId('status').classList.contains('error')) showStatus('Данные загружены из SQLite.');
  } finally {
    if (sequence === state.listSequence) byId('habit-list').setAttribute('aria-busy', 'false');
  }
}

// Обновление по таймеру или фокусу не запускаем во время сохранения данных.
async function safeRefresh(announce = false) {
  if (state.busy) return;
  try { await refresh({ announce }); } catch (error) { showStatus(error.message, true); }
}

// После закрытия диалога возвращаем фокус на кнопку открытия или на добавление привычки.
function restoreFocus() {
  if (state.opener?.isConnected) state.opener.focus();
  else byId('new-habit').focus();
}

// Один HTML-dialog используется и для создания, и для переименования; режим определяется editingId.
function openHabitDialog(habit, opener = byId('new-habit')) {
  if (state.busy) return;
  state.editingId = habit?.id;
  state.opener = opener;
  byId('habit-form').reset();
  byId('habit-name').value = habit?.name || '';
  byId('dialog-title').textContent = habit ? 'Изменить привычку' : 'Новая привычка';
  byId('save-habit').textContent = habit ? 'Сохранить' : 'Создать привычку';
  byId('form-error').hidden = true;
  habitDialog.showModal();
  byId('habit-name').focus();
}

// До DELETE показываем подтверждение и предупреждаем об удалении всей истории привычки.
function openDeleteDialog(habit, opener) {
  if (state.busy) return;
  state.deleting = habit;
  state.opener = opener;
  byId('delete-text').textContent = `Вы собираетесь удалить привычку «${habit.name}».`;
  byId('delete-error').hidden = true;
  deleteDialog.showModal();
  byId('cancel-delete').focus();
}

// Перед отметкой проверяем дату сервера: за время открытой вкладки мог наступить новый день.
async function toggleToday(habit) {
  if (state.busy) return;
  const shownToday = state.today;
  const desiredDone = !habit.done_today;
  setBusy(true);
  try {
    const current = await api(`/api/habits/${habit.id}`);
    if (current.today !== shownToday) {
      await refresh();
      showStatus('Дата изменилась. Данные обновлены — отметьте привычку за новый день.');
      return;
    }
    await api(`/api/habits/${habit.id}/check`, { method: desiredDone ? 'POST' : 'DELETE' });
    await refresh();
    showStatus(desiredDone ? 'Выполнение за сегодня отмечено.' : 'Сегодняшняя отметка отменена.');
  } catch (error) {
    showStatus(error.message, true);
    if (error.status === 404) await refresh().catch(() => {});
  } finally { setBusy(false); }
}

// Перехватываем отправку формы: POST создаёт, PUT переименовывает, затем перечитываем список.
byId('habit-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  const name = byId('habit-name').value.trim();
  if (!name) {
    byId('form-error').textContent = 'Введите название привычки.';
    byId('form-error').hidden = false;
    byId('habit-name').focus();
    return;
  }
  const editing = state.editingId !== undefined;
  const id = state.editingId;
  setBusy(true);
  byId('form-error').hidden = true;
  try {
    await api(editing ? `/api/habits/${id}` : '/api/habits', { method: editing ? 'PUT' : 'POST', ...requestBody(name) });
    habitDialog.close();
    await refresh();
    showStatus(editing ? 'Название привычки обновлено.' : 'Привычка добавлена. Можно отметить первое выполнение.');
  } catch (error) {
    if (habitDialog.open) {
      byId('form-error').textContent = error.message;
      byId('form-error').hidden = false;
    } else showStatus(error.message, true);
  } finally {
    setBusy(false);
    if (!habitDialog.open) restoreFocus();
  }
});

// Удаляем запись только после подтверждения; окончательное решение о существовании ID принимает сервер.
byId('confirm-delete').addEventListener('click', async () => {
  if (state.busy || !state.deleting) return;
  const habit = state.deleting;
  setBusy(true);
  byId('delete-error').hidden = true;
  try {
    await api(`/api/habits/${habit.id}`, { method: 'DELETE' });
    deleteDialog.close();
    await refresh();
    showStatus('Привычка и история её отметок удалены.');
  } catch (error) {
    if (deleteDialog.open) {
      byId('delete-error').textContent = error.message;
      byId('delete-error').hidden = false;
    } else showStatus(error.message, true);
  } finally {
    setBusy(false);
    if (!deleteDialog.open) restoreFocus();
  }
});

// Календарь отображает даты журнала; изменять отметку можно только за сегодня.
function renderCalendar(dates) {
  const start = new Date(`${state.month}-01T12:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  const offset = (start.getUTCDay() + 6) % 7;
  const count = end.getUTCDate();
  const done = new Set(dates);
  const label = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start);
  byId('month-title').textContent = label.charAt(0).toUpperCase() + label.slice(1);
  byId('calendar-caption').textContent = `Отметки за ${label}`;
  const body = byId('calendar-days');
  body.replaceChildren();
  const slots = Math.ceil((offset + count) / 7) * 7;
  let row;
  for (let slot = 0; slot < slots; slot += 1) {
    if (slot % 7 === 0) { row = document.createElement('tr'); body.append(row); }
    const cell = document.createElement('td');
    const number = slot - offset + 1;
    if (number >= 1 && number <= count) {
      const day = `${state.month}-${String(number).padStart(2, '0')}`;
      const isDone = done.has(day);
      cell.classList.add('day');
      cell.classList.toggle('is-today', day === state.today);
      cell.classList.toggle('is-logged', isDone);
      cell.classList.toggle('is-future', day > state.today);
      const time = document.createElement('time');
      time.dateTime = day;
      time.textContent = String(number);
      const explanation = document.createElement('span');
      explanation.className = 'sr-only';
      explanation.textContent = `, ${dateLabel(day)}${day === state.today ? ', сегодня' : ''}, ${isDone ? 'выполнено' : day > state.today ? 'будущий день' : 'нет отметки'}`;
      cell.append(time, explanation);
      if (isDone) {
        const dot = document.createElement('span');
        dot.className = 'day-dot';
        dot.setAttribute('aria-hidden', 'true');
        cell.append(dot);
      }
    } else cell.setAttribute('aria-hidden', 'true');
    row.append(cell);
  }
}

// Загружаем даты выбранного месяца; устаревшие ответы не подменяют новый выбор пользователя.
async function loadCalendar() {
  const sequence = ++state.calendarSequence;
  updateControls();
  if (!state.month) return;
  if (!state.calendarId) {
    renderCalendar([]);
    byId('calendar-state').textContent = 'Добавьте привычку, чтобы вести календарь отметок.';
    return;
  }
  byId('calendar-state').textContent = 'Загрузка отметок…';
  try {
    const data = await api(`/api/habits/${state.calendarId}/logs?${new URLSearchParams({ month: state.month })}`);
    if (sequence !== state.calendarSequence) return;
    renderCalendar(data.dates);
    byId('calendar-state').textContent = `В этом месяце выполнено: ${data.dates.length} ${dayEnding(data.dates.length)}. Отметки доступны только за сегодня.`;
  } catch (error) {
    if (sequence !== state.calendarSequence) return;
    renderCalendar([]);
    byId('calendar-state').textContent = error.message;
    showStatus(error.message, true);
  }
}

// Переключаем панели и ARIA-состояния вкладок, затем обновляем данные с сервера.
async function switchView(view) {
  state.view = view;
  for (const [name, tabId, panelId] of [['habits', 'habits-tab', 'habits-panel'], ['calendar', 'calendar-tab', 'calendar-panel']]) {
    const selected = name === view;
    byId(tabId).setAttribute('aria-selected', String(selected));
    byId(tabId).tabIndex = selected ? 0 : -1;
    byId(panelId).hidden = !selected;
  }
  await safeRefresh();
}

// Месяцы переключаются календарными операциями, без вычитания условных 30 дней.
function changeMonth(delta) {
  if (state.busy || !state.month) return;
  const date = new Date(`${state.month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  const month = `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  if (month < '0001-01' || month > state.today.slice(0, 7)) return;
  state.month = month;
  loadCalendar();
}

byId('new-habit').addEventListener('click', () => openHabitDialog(undefined, byId('new-habit')));
byId('empty-add').addEventListener('click', () => openHabitDialog(undefined, byId('empty-add')));
for (const id of ['close-habit-dialog', 'cancel-habit']) byId(id).addEventListener('click', () => habitDialog.close());
byId('cancel-delete').addEventListener('click', () => deleteDialog.close());
habitDialog.addEventListener('close', () => { state.editingId = undefined; if (!state.busy) restoreFocus(); });
deleteDialog.addEventListener('close', () => { state.deleting = undefined; if (!state.busy) restoreFocus(); });
for (const dialog of [habitDialog, deleteDialog]) dialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); });
byId('habits-tab').addEventListener('click', () => switchView('habits'));
byId('calendar-tab').addEventListener('click', () => switchView('calendar'));
// Стрелки, Home и End позволяют переключать вкладки без мыши.
document.querySelector('[role="tablist"]').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || state.busy) return;
  event.preventDefault();
  const view = event.key === 'Home' ? 'habits' : event.key === 'End' ? 'calendar' : state.view === 'habits' ? 'calendar' : 'habits';
  byId(`${view}-tab`).focus();
  switchView(view);
});
// Кнопки фильтра передают all/pending/done в API; данные БД при фильтрации не меняются.
for (const filter of document.querySelectorAll('[data-filter]')) filter.addEventListener('click', () => {
  state.filter = filter.dataset.filter;
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button === filter));
  safeRefresh();
});
byId('refresh').addEventListener('click', () => safeRefresh(true));
byId('calendar-habit').addEventListener('change', () => { state.calendarId = byId('calendar-habit').value; loadCalendar(); });
byId('previous-month').addEventListener('click', () => changeMonth(-1));
byId('next-month').addEventListener('click', () => changeMonth(1));
byId('calendar-check').addEventListener('click', () => {
  const habit = state.allHabits.find((item) => String(item.id) === state.calendarId);
  if (habit) toggleToday(habit);
});
// Примеры создаются обычным POST через API; это такие же редактируемые и удаляемые привычки.
byId('add-examples').addEventListener('click', async () => {
  if (state.busy) return;
  setBusy(true);
  try {
    for (const name of ['Читать 20 минут', 'Зарядка', 'Пить воду']) {
      try { await api('/api/habits', { method: 'POST', ...requestBody(name) }); } catch (error) { if (error.status !== 409) throw error; }
    }
    await refresh();
    showStatus('Примеры добавлены. Их можно переименовать или удалить.');
  } catch (error) {
    showStatus(error.message, true);
    await refresh().catch(() => {});
  } finally { setBusy(false); }
});
// При возвращении к вкладке и раз в минуту проверяем сервер: могла измениться дата или список.
window.addEventListener('focus', () => safeRefresh());
window.addEventListener('online', () => safeRefresh(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) safeRefresh(); });
window.setInterval(() => { if (!document.hidden) safeRefresh(); }, 60000);
safeRefresh(true);
