const form = document.querySelector('#course-form');
const nameInput = document.querySelector('#course-name');
const teacherInput = document.querySelector('#teacher');
const creditsInput = document.querySelector('#credits');
const filter = document.querySelector('#filter-teacher');
const table = document.querySelector('#courses');
const message = document.querySelector('#message');
const save = document.querySelector('#save');
const cancel = document.querySelector('#cancel');
const refresh = document.querySelector('#refresh');
let teachers = [];
let editingId;
let loading = 0;
let busy = false;

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

async function api(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { cache: 'no-store', ...options });
  } catch {
    throw new Error('Сервер недоступен. Проверьте запуск ЛР7 и обновите список.');
  }
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Ошибка HTTP ${response.status}`);
  return data;
}

function resetForm() {
  editingId = undefined;
  form.reset();
  document.querySelector('#form-title').textContent = 'Добавить курс';
  save.textContent = 'Добавить';
  cancel.hidden = true;
}

function setBusy(value) {
  busy = value;
  for (const element of document.querySelectorAll('button, input, select')) element.disabled = value;
}

function startEditing(course) {
  if (busy) return;
  editingId = course.id;
  nameInput.value = course.course_name;
  teacherInput.value = String(course.teacher_id);
  creditsInput.value = String(course.credits);
  document.querySelector('#form-title').textContent = `Редактировать курс №${course.id}`;
  save.textContent = 'Сохранить';
  cancel.hidden = false;
  nameInput.focus();
}

function renderCourses(courses) {
  table.replaceChildren();
  for (const course of courses) {
    const row = document.createElement('tr');
    const teacher = teachers.find((item) => item.id === course.teacher_id);
    for (const value of [course.id, course.course_name, `${teacher?.name || 'Не найден'} (ID ${course.teacher_id})`, course.credits]) {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      row.append(cell);
    }
    const actions = document.createElement('td');
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Изменить';
    edit.disabled = busy;
    edit.addEventListener('click', () => startEditing(course));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Удалить';
    remove.disabled = busy;
    remove.addEventListener('click', () => deleteCourse(course));
    actions.append(edit, remove);
    row.append(actions);
    table.append(row);
  }
  document.querySelector('#count').textContent = `Найдено курсов: ${courses.length}`;
  document.querySelector('#empty').hidden = courses.length !== 0;
}

async function loadCourses() {
  const request = ++loading;
  const query = filter.value ? `?${new URLSearchParams({ teacher_id: filter.value })}` : '';
  const courses = await api(`/api/courses${query}`);
  if (request === loading) renderCourses(courses);
}

async function deleteCourse(course) {
  if (busy || !window.confirm(`Удалить курс «${course.course_name}»?`)) return;
  setBusy(true);
  try {
    await api(`/api/courses/${course.id}`, { method: 'DELETE' });
    if (editingId === course.id) resetForm();
    await loadCourses();
    showMessage('Курс удалён.');
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    setBusy(false);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const course = { course_name: nameInput.value.trim(), teacher_id: Number(teacherInput.value), credits: Number(creditsInput.value) };
  if (!course.course_name || !Number.isFinite(course.credits) || course.credits <= 0) {
    showMessage('Введите название и положительное число кредитов.', true);
    return;
  }
  const editing = editingId !== undefined;
  setBusy(true);
  try {
    await api(editing ? `/api/courses/${editingId}` : '/api/courses', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(course)
    });
    resetForm();
    await loadCourses();
    showMessage(editing ? 'Изменения сохранены.' : 'Курс добавлен.');
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    setBusy(false);
  }
});

cancel.addEventListener('click', resetForm);
async function refreshCourses() {
  try {
    await loadCourses();
    showMessage('Список обновлён.');
  } catch (error) {
    showMessage(error.message, true);
  }
}
filter.addEventListener('change', refreshCourses);
refresh.addEventListener('click', refreshCourses);

async function initialize() {
  try {
    teachers = await api('/api/teachers');
    for (const teacher of teachers) {
      teacherInput.add(new Option(`${teacher.name} (ID ${teacher.id})`, String(teacher.id)));
      filter.add(new Option(`${teacher.name} (ID ${teacher.id})`, String(teacher.id)));
    }
    await loadCourses();
    save.disabled = false;
    showMessage('Данные загружены из SQLite.');
  } catch (error) {
    showMessage(error.message + ' Перезагрузите страницу после запуска сервера.', true);
  }
}
initialize();
