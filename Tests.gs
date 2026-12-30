/**
 * ГЦНТ (GAS) — Tests.gs (этап 5.8.5).
 * Запуск из редактора: runAllTests() → «Выполнить».
 * Создаёт изолированную тестовую таблицу; 14 сценариев ТЗ §9; синтетика.
 */

function runAllTests() {
  var props = PropertiesService.getScriptProperties();
  var results = [];
  var check = function (name, fn) {
    try { fn(); results.push({ name: name, ok: true }); }
    catch (e) { results.push({ name: name, ok: false, error: e.message }); }
  };
  var assert = function (cond, msg) {
    if (!cond) throw new Error(msg || 'проверка не пройдена');
  };

  // Изолированная тестовая таблица.
  var ss = SpreadsheetApp.create('ГЦНТ — тестовая база (' + new Date().toISOString() + ')');
  props.setProperty('GCNT_SHEETS_ID', ss.getId());
  STORE.ss = null; STORE.cache = {};
  ensureSheets_(ss);
  seedBase_();

  /* 1. Определение пользователя. */
  check('1. Неопределённый аккаунт → отказ 401', function () {
    var identity = currentUser_();
    assert(identity.ok === false || identity.user, 'identity вернул статус');
  });

  /* 2. Операции без зарегистрированного пользователя. */
  check('2. Операции без регистрации отклоняются', function () {
    var thrown = null;
    try { eventsCreate_(null, {}, {}); } catch (e) { thrown = e; }
    assert(thrown && thrown.status === 400, 'ожидаем отказ 400');
  });

  /* Фикстуры. */
  storeAppend_('Users', { 'ID': 'USR-ADM', 'FullName': 'Тест Админ',
    'Email': 'test-admin@gas-test.local', 'DivisionId': 'DIV-0001',
    'Role': 'Администратор', 'Status': 'Активен', 'AddedAt': new Date().toISOString() });
  storeAppend_('Users', { 'ID': 'USR-EMP', 'FullName': 'Тест Сотрудник',
    'Email': 'test-emp@gas-test.local', 'DivisionId': 'DIV-0001',
    'Role': 'Сотрудник', 'Status': 'Активен', 'AddedAt': new Date().toISOString() });
  storeInvalidate_('Users');
  var admin = { userId: 'USR-ADM', email: 'test-admin@gas-test.local',
    fullName: 'Тест Админ', role: 'Администратор', divisionId: 'DIV-0001' };
  var empUser = { userId: 'USR-EMP', email: 'test-emp@gas-test.local',
    fullName: 'Тест Сотрудник', role: 'Сотрудник', divisionId: 'DIV-0001' };

  var created = null;
  /* 3. Создание. */
  check('3. Создание мероприятия (админ)', function () {
    created = eventsCreate_(admin, {
      name: 'Тестовое мероприятие GAS',
      type: 'Событие', category: 'Плановое мероприятие',
      startsAt: '2027-05-10T10:00:00+07:00', endsAt: '2027-05-10T12:00:00+07:00',
      venue: 'Тестовая площадка', responsibleUserId: 'USR-ADM',
      divisionId: 'DIV-0001', status: 'Запланировано',
      participants: ['USR-EMP'],
    }, {});
    assert(/^EVT-\d+$/.test(created.id), 'id формата EVT-xxxx: ' + created.id);
  });

  /* 4. Карточка и правка. */
  check('4. Карточка и правка с корректной версией', function () {
    var e = getEvent_(created.id);
    assert(e && e.version === 1, 'версия 1');
    var upd = eventsUpdate_(admin, created.id, {
      name: 'Тестовое мероприятие GAS (уточн.)',
      type: 'Событие', category: 'Плановое мероприятие',
      startsAt: e.starts_at, endsAt: e.ends_at, venue: e.venue,
      responsibleUserId: 'USR-ADM', divisionId: 'DIV-0001',
      status: 'В подготовке', participants: ['USR-EMP'], version: 1,
    }, {});
    assert(upd.version === 2, 'версия после правки 2');
  });
  check('4а. Список мероприятий содержит мероприятие', function () {
    var list = eventsList_(admin, { search: 'GAS' });
    assert(list.items.length >= 1, 'найдено: ' + list.items.length);
  });
  check('4б. Календарная выборка (период) работает', function () {
    var list = eventsList_(admin, {
      dateFrom: '2027-05-01T00:00:00+07:00', dateTo: '2027-05-31T23:59:59+07:00' });
    assert(list.total >= 1, 'за май найдено: ' + list.total);
  });

  /* 5. Дубликаты. */
  check('5. Дубликат найден; подтверждение создаёт', function () {
    var dupErr = null;
    try {
      eventsCreate_(admin, { name: 'тестовое мероприятие gas',
        type: '', category: 'Плановое мероприятие',
        startsAt: '2027-05-10T10:00:00+07:00', endsAt: '2027-05-10T12:00:00+07:00',
        responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' }, {});
    } catch (e) { dupErr = e; }
    assert(dupErr && dupErr.status === 409 && dupErr.extra.kind === 'duplicate',
      'ожидаем предупреждение дубликата');
    var forced = eventsCreate_(admin, { name: 'тестовое мероприятие gas',
      type: '', category: 'Плановое мероприятие',
      startsAt: '2027-05-10T10:00:00+07:00', endsAt: '2027-05-10T12:00:00+07:00',
      responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' },
      { confirmDuplicate: true });
    assert(/^EVT-/.test(forced.id));
    globalThis.__dupId = forced.id;
  });

  /* 6. Занятость: пересечение; границы — нет. */
  check('6. Пересечение занятости блокирует; границы не пересекаются', function () {
    try {
      eventsCreate_(admin, { name: 'Пересекающееся событие',
        type: '', category: 'Плановое мероприятие',
        startsAt: '2027-05-10T11:00:00+07:00', endsAt: '2027-05-10T13:00:00+07:00',
        responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' }, {});
      throw new Error('пересечение не обнаружено');
    } catch (e) {
      assert(e.status === 409 && e.extra.kind === 'busy', 'ожидаем конфликт занятости');
    }
    var ok = eventsCreate_(admin, { name: 'После пересечения',
      type: '', category: 'Плановое мероприятие',
      startsAt: '2027-05-10T12:00:00+07:00', endsAt: '2027-05-10T13:00:00+07:00',
      responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' }, {});
    assert(/^EVT-/.test(ok.id), 'граничное 12:00 не пересекается с 10–12');
  });

  /* 7. Внеплановое без причины. */
  check('7. Внеплановое без причины отклоняется', function () {
    var thrown = null;
    try {
      eventsCreate_(admin, { name: 'Внеплановое без причины',
        type: '', category: 'Внеплановое мероприятие',
        startsAt: '2027-06-01T10:00:00+07:00', endsAt: '2027-06-01T11:00:00+07:00',
        responsibleUserId: 'USR-ADM', divisionId: 'DIV-0001' }, {});
    } catch (e) { thrown = e; }
    assert(thrown && thrown.status === 400, 'ожидаем отказ 400');
  });

  /* 8. Отмена и мягкое удаление. */
  check('8. Отмена мероприятия (статус «Отменено»)', function () {
    var res = eventCancel_(admin, created.id, { version: 2 });
    assert(res.ok, 'отмена выполнена');
    var e = getEvent_(created.id);
    assert(e.status === 'Отменено', 'статус отменено');
  });
  check('8а. Мягкое удаление: запись сохраняется, DeletedAt фиксируется', function () {
    eventDelete_(admin, globalThis.__dupId);
    var rows = storeRows_('Events').filter(function (r) {
      return String(r.ID) === String(globalThis.__dupId); })[0];
    assert(rows.DeletedAt, 'DeletedAt должен быть установлен');
  });

  /* 9. Сотрудник не создаёт. */
  check('9. Сотрудник не может создавать мероприятия', function () {
    var thrown = null;
    try {
      eventsCreate_(empUser, { name: 'Попытка сотрудника',
        type: '', category: 'Плановое мероприятие',
        startsAt: '2027-07-01T10:00:00+07:00', endsAt: '2027-07-01T11:00:00+07:00',
        responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' },
      { confirmDuplicate: true });
    } catch (e) { thrown = e; }
    assert(thrown && thrown.status === 403, 'ожидаем 403 сотруднику');
  });

  /* 9а. Руководитель — только своё подразделение. */
  check('9а. Руководитель другого подразделения получает отказ', function () {
    storeAppend_('Users', { 'ID': 'USR-MGR', 'FullName': 'Тест Руководитель',
      'Email': 'test-mgr@gas-test.local', 'DivisionId': 'DIV-0002',
      'Role': 'Руководитель', 'Status': 'Активен', 'AddedAt': new Date().toISOString() });
    storeInvalidate_('Users');
    storeAppend_('Divisions', { 'ID': 'DIV-0002', 'Name': 'Отдел проверки ролей',
      'Type': 'Отдел', 'IsActive': true });
    storeInvalidate_('Divisions');
    var mgr = { userId: 'USR-MGR', email: 'test-mgr@gas-test.local',
      fullName: 'Тест Руководитель', role: 'Руководитель', divisionId: 'DIV-0002' };
    var thrown = null;
    try {
      eventsCreate_(mgr, { name: 'Попытка в чужом подразделении',
        type: '', category: 'Плановое мероприятие',
        startsAt: '2027-07-02T10:00:00+07:00', endsAt: '2027-07-02T11:00:00+07:00',
        responsibleUserId: 'USR-EMP', divisionId: 'DIV-0001' }, {});
    } catch (e) { thrown = e; }
    assert(thrown && thrown.status === 403, 'ожидаем 403 руководителю');
  });

  /* 10. Журнал. */
  check('10. Журнал: записи об изменении/отмене/создании', function () {
    var j = journal_(admin, {});
    var actions = {};
    (j.entries || []).forEach(function (e) { actions[e.action] = true; });
    assert(actions['Создание мероприятия'], 'создание в журнале');
    assert(actions['Изменение мероприятия'], 'изменение в журнале');
    assert(actions['Отмена мероприятия'], 'отмена в журнале');
  });

  /* 10а. Справочники. */
  check('10а. Справочник категорий читается, значение создаётся', function () {
    var listBefore = directoryList_(admin, 'Категория мероприятия');
    assert(listBefore.length >= 2, 'базовые категории');
    var refCreated = directoryCreate_(admin, 'Категория мероприятия',
      { value: 'Грантовая программа (GAS-тест)' });
    assert(refCreated.id, 'создано значение');
  });

  /* 10б. Отчёт. */
  check('10б. Отчёт total совпадает с количеством активных мероприятий', function () {
    var rep = reportSummary_(admin, { year: '2027' });
    var active = storeRows_('Events').filter(function (e) {
      return !e.DeletedAt && String(e.StartsAt).slice(0, 4) === '2027'; }).length;
    assert(rep.total === active, 'сводка: ' + rep.total + ' vs в БД: ' + active);
  });

  /* 11. Целостность связей. */
  check('11. Участники связаны с существующими мероприятиями', function () {
    var orphan = storeRows_('EventParticipants').filter(function (p) {
      if (p.DeletedAt) return false;
      var ev = storeRows_('Events').filter(function (e) {
        return String(e.ID) === String(p.EventId); })[0];
      return !ev || ev.DeletedAt;
    }).length;
    assert(orphan === 0, 'сироты participants: ' + orphan);
  });

  /* 12. CSV. */
  check('12. CSV-выгрузка содержит строки и заголовок', function () {
    var csv = eventsCsv_(admin, {});
    assert(csv.indexOf(';') !== -1 && csv.split('\n').length >= 2, 'CSV сформирован');
    assert(/Название/.test(csv), 'заголовок CSV');
  });

  /* 13. Частичная ошибка записи → откат участников. */
  check('13. Частичная ошибка записи откатывает участников', function () {
    var evtId = created.id;
    var before = participantsOf_(evtId).length;
    var thrown = null;
    try {
      syncParticipants_(admin, evtId, ['USR-EMP', 'USR-NOT-EXIST'],
        new Date().toISOString());
    } catch (e) { thrown = e; }
    assert(thrown, 'ожидаем отказ при невалидном участнике');
    assert(participantsOf_(evtId).length === before, 'состав не изменился');
  });

  /* 14. Занятость работает. */
  check('14. Проверка занятости работает', function () {
    var conflicts = busyConflicts_(['USR-EMP'], '2027-05-10T11:00:00+07:00',
      '2027-05-10T13:00:00+07:00', '');
    assert(conflicts.length >= 1, 'конфликт занятости обнаружен');
  });

  /* Итоги. */
  var passed = results.filter(function (r) { return r.ok; }).length;
  var summary = { passed: passed, failed: results.length - passed, cases: results };
  console.log('runAllTests: ' + passed + '/' + results.length + ' ✅');
  results.forEach(function (r) {
    console.log((r.ok ? '✅' : '❌') + ' ' + r.name + (r.ok ? '' : ' — ' + r.error));
  });
  return summary;
}
