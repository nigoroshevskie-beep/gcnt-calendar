/**
 * ГЦНТ (GAS-версия, этап 5.8) — Store.gs
 * Пакетное чтение/запись Google Sheets. Все обращения — по диапазонам,
 * никогда по ячейкам. Структура листов создаётся автоматически (5.8.2).
 */

var SHEETS_DEF = {
  Events: ['ID', 'Name', 'NameNorm', 'Type', 'Category', 'StartsAt', 'EndsAt',
    'VenueText', 'ResponsibleUserId', 'ResponsibleName', 'DivisionId', 'Status', 'Description',
    'Format', 'Note', 'UnplannedReason', 'Version', 'CreatedAt', 'CreatedBy',
    'UpdatedAt', 'UpdatedBy', 'DeletedAt'],
  Users: ['ID', 'FullName', 'Email', 'DivisionId', 'Role', 'Status',
    'AddedAt', 'LastLoginAt', 'Note', 'DeletedAt'],
  Employees: ['ID', 'FullName', 'Position', 'DivisionId', 'Phone', 'Email',
    'IsActive', 'UserId', 'Note', 'DeletedAt'],
  Divisions: ['ID', 'Name', 'Type', 'Head', 'Phone', 'Email', 'IsActive',
    'Note', 'DeletedAt'],
  Directory: ['ID', 'Category', 'Value', 'SortOrder', 'IsActive', 'Note', 'DeletedAt'],
  EventParticipants: ['ID', 'EventId', 'UserId', 'ParticipantRole',
    'Confirmed', 'Note', 'CreatedAt', 'DeletedAt'],
  AuditLog: ['ID', 'At', 'ActorEmail', 'ActorRole', 'Event', 'ObjectType',
    'ObjectId', 'Description', 'Details'],
  Settings: ['Key', 'Value', 'Description', 'UpdatedAt'],
};

var STORE = { ss: null, cache: {} };

/**
 * Общая таблица мероприятий. Если задан идентификатор ниже — приложение
 * хранит все данные в этой таблице (свои листы создаются внутри неё),
 * а не создаёт новую. Дальнейшие изменения мероприятий сохраняются здесь.
 */
var GCNT_SHEETS_ID_DEFAULT = '1cQ80EnzshMYgK0Gj572p79ishcz6HBIRgQ-usi-llZY';

/** Открытие единой таблицы (создание при первом запуске). */
function storeOpen() {
  if (STORE.ss) return STORE.ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('GCNT_SHEETS_ID') || GCNT_SHEETS_ID_DEFAULT;
  if (id) {
    if (String(id) === String(GCNT_SHEETS_ID_DEFAULT)) {
      // Основная таблица: при недоступности сразу кричим, а не создаём пустую базу.
      try {
        STORE.ss = SpreadsheetApp.openById(id);
      } catch (e) {
        throw new Error('Основная таблица мероприятий недоступна скрипту (' + id +
          '). Откройте таблицу и раздайте её аккаунту, из которого запускается приложение, с правом «Редактор».');
      }
    } else {
      try {
        STORE.ss = SpreadsheetApp.openById(id);
        ensureSheets_(STORE.ss);
        return STORE.ss;
      } catch (e) { /* таблица недоступна — создаём новую */ }
    }
  }
  if (!STORE.ss) {
    var ss = SpreadsheetApp.create('ГЦНТ — База (GAS-версия)');
    props.setProperty('GCNT_SHEETS_ID', ss.getId());
    STORE.ss = ss;
  }
  ensureSheets_(STORE.ss);
  return STORE.ss;
}

/**
 * Перепривязка к основной таблице мероприятий: удаляет старое свойство
 * (например, после случайного создания пустой базы) и проверяет доступ.
 * Запускать из редактора: Выполнить → rebindMainSheet.
 */
function rebindMainSheet() {
  PropertiesService.getScriptProperties().deleteProperty('GCNT_SHEETS_ID');
  var ss = storeOpen();
  var names = ss.getSheets().map(function (s) { return s.getName(); });
  Logger.log('Основная таблица: ' + ss.getUrl());
  Logger.log('Листы: ' + names.join(', '));
  Logger.log('Если в списке есть лист с колонками «Название/Дата начала» — запускайте setup.');
  return ss.getUrl();
}

/** 5.8.2: листы с заголовками идемпотентно. */
function ensureSheets_(ss) {
  var existing = {};
  ss.getSheets().forEach(function (s) { existing[s.getName()] = true; });
  Object.keys(SHEETS_DEF).forEach(function (name) {
    if (existing[name]) return;
    var headers = SHEETS_DEF[name];
    var sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  ['Лист1', 'Sheet1'].forEach(function (name) {
    var def = ss.getSheetByName(name);
    if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  });
}

/** Утверждённая конфигурация: настройки, категории, подразделения. */
function seedBase_() {
  var ss = storeOpen();
  var settings = [['Название приложения',
      'Календарь мероприятий ГЦНТ', 'Отображаемое название']];
  writeToSheet_(ss, 'Settings', settings, { wipe: true, keyCol: 0 });
  var cats = [['Категория мероприятия', 'Плановое мероприятие', 1],
    ['Категория мероприятия', 'Внеплановое мероприятие', 2]];
  writeToSheet_(ss, 'Directory', cats.map(function (s, i) {
    return ['REF-' + ('0000' + (i + 1)).slice(-4)].concat(s, [true, '', '', '']);
  }), { wipe: true });
  var divs = [
    'Отдел культурно-досуговой деятельности', 'Отдел методики и аналитики',
    'Отдел народного творчества', 'Проектный отдел',
    'Сектор ИЗО и ДПИ', 'Сектор музыкального творчества',
    'Сектор традиционной культуры', 'Сектор хореографического искусства',
    'Ансамбль «Сибирская вечора»'];
  // Подразделения заносим только в пустой справочник — повторный
  // запуск настройки не трогает уже созданные записи.
  if (!storeRows_('Divisions').length) {
    writeToSheet_(ss, 'Divisions', divs.map(function (n, i) {
      var type = n.indexOf('Сектор') === 0 ? 'Сектор'
        : (n.indexOf('Ансамбль') === 0 ? 'Творческий коллектив' : 'Отдел');
      return ['DIV-' + ('0000' + (i + 1)).slice(-4), n, type, '', '', '', true, '', '', ''];
    }), { wipe: true });
  }
}

function writeToSheet_(ss, name, rows, opts) {
  opts = opts || {};
  var sh = ss.getSheetByName(name);
  var headers = SHEETS_DEF[name];
  if (opts.wipe) {
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).clearContent();
  }
  if (rows.length) {
    var start = sh.getLastRow() + 1;
 rows = rows.map(function (r) {
     var out = [];
     for (var i = 0; i < headers.length; i++) out.push(i < r.length ? r[i] : '');
     return out;
   });
   sh.getRange(start, 1, rows.length, headers.length).setValues(rows);
  }
}

/** Пакетное чтение листа: массив объектов (+ __row — номер строки). */
function storeRows_(name) {
  if (STORE.cache[name]) return STORE.cache[name];
  var sh = storeOpen().getSheetByName(name);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var headers = SHEETS_DEF[name];
  var values = sh.getRange(2, 1, last - 1, headers.length).getValues();
  var out = [];
  values.forEach(function (row, i) {
    if (String(row.join('')) === '') return;
    var obj = { __row: i + 2 };
    headers.forEach(function (h, c) {
      var v = row[c];
      if (v instanceof Date) v = v.toISOString();
      obj[h] = v; // строки/числа/boolean
    });
    out.push(obj);
  });
  STORE.cache[name] = out;
  return out;
}

function storeInvalidate_(name) {
  delete STORE.cache[name];
}

/** Последовательный ID в формате PREFIX-0001 (по существующим записям). */
function nextId_(name, prefix) {
  var max = 0;
  storeRows_(name).forEach(function (row) {
    var m = new RegExp('^' + prefix + '-(\\d+)$').exec(String(row.ID));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return prefix + '-' + ('0000' + (max + 1)).slice(-4);
}

/** Добавление строки (по заголовкам). Возвращает объект с ID. */
function storeAppend_(name, obj) {
  var headers = SHEETS_DEF[name];
  var sh = storeOpen().getSheetByName(name);
  var rowLine = headers.map(function (h) {
    var v = obj[h];
    return v === undefined || v === null ? '' : v;
  });
  var start = sh.getLastRow() + 1;
  sh.getRange(start, 1, 1, headers.length).setValues([rowLine]);
  obj.__row = start;
  storeInvalidate_(name);
  return obj;
}

/** Пакетное добавление строк (один вызов setValues). */
function storeAppendMany_(name, objs) {
  if (!objs.length) return;
  var headers = SHEETS_DEF[name];
  var sh = storeOpen().getSheetByName(name);
  var lines = objs.map(function (obj) {
    return headers.map(function (h) {
      var v = obj[h];
      return v === undefined || v === null ? '' : v;
    });
  });
  var start = sh.getLastRow() + 1;
  sh.getRange(start, 1, lines.length, headers.length).setValues(lines);
  storeInvalidate_(name);
}

/** Изменение строки по ID (patch — частичные поля). */
function storeUpdateById_(name, id, patch) {
  var rows = storeRows_(name);
  var target = rows.filter(function (r) { return String(r.ID) === String(id); })[0];
  if (!target) return null;
  var headers = SHEETS_DEF[name];
  var patchObj = {};
  Object.keys(patch).forEach(function (k) {
    if (headers.indexOf(k) !== -1) patchObj[k] = patch[k];
  });
  var merged = headers.map(function (h) {
    if (patchObj.hasOwnProperty(h)) return patchObj[h];
    var v = target[h];
    return v === undefined ? '' : v;
  });
  var sh = storeOpen().getSheetByName(name);
  sh.getRange(target.__row, 1, 1, headers.length).setValues([merged]);
  storeInvalidate_(name);
  return merged;
}

/** Мягкое удаление: DeletedAt = now. */
function storeSoftDelete_(name, id) {
  return storeUpdateById_(name, id, { DeletedAt: new Date().toISOString() });
}
