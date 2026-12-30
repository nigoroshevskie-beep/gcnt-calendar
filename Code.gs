/**
 * ГЦНТ — Code.gs
 * Точка входа и маршрутизация страниц GAS.
 */

var PAGES = {
  '': 'index',
  'index': 'index',
  'calendar': 'calendar',
  'events': 'events',
  'reports': 'reports',
  'journal': 'journal',
  'settings': 'settings',
  'login': 'login',
  'admin': 'admin'
};

function doGet(e) {
  var requestedPage = '';

  if (e && e.parameter && e.parameter.p) {
    requestedPage = String(e.parameter.p);
  }

  var page = Object.prototype.hasOwnProperty.call(PAGES, requestedPage)
    ? PAGES[requestedPage]
    : 'index';

  try {
    var template = HtmlService.createTemplateFromFile(page);
    template.webAppUrl = ScriptApp.getService().getUrl();

    return template.evaluate()
      .setTitle('Календарь мероприятий — Государственный центр народного творчества Красноярского края')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');

  } catch (error) {
    console.error('doGet: ошибка загрузки страницы ' +
      page + ': ' + error.message);

    return HtmlService.createHtmlOutput(
      '<!DOCTYPE html><html lang="ru"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>Ошибка</title><body style="font-family:Arial;padding:30px">' +
      '<h2>Не удалось открыть страницу</h2>' +
      '<p>Обратитесь к администратору системы.</p>' +
      '</body></html>'
    ).setTitle('Ошибка — Календарь мероприятий ГЦНТ');
  }
}

/** Подключение HTML-фрагментов. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** Подключение CSS-фрагмента. */
function styles() {
  return '<style>' +
    HtmlService.createHtmlOutputFromFile('css-styles').getContent() +
    '</style>';
}

var GCNT_LOGO_BASE64 = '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';

/**
 * Логотип ГЦНТ («90 лет»): картинка вшита в код, но её нельзя вставить
 * как data URI — контейнер Apps Script блокирует их. Поэтому один раз
 * скрипт кладёт картинку на свой Google Диск (файл виден всем, у кого
 * есть ссылка) и отдаёт страницы со ссылкой на неё.
 */
function logoImageFileId_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('GCNT_LOGO_FILE_ID');
  if (id) {
    try { DriveApp.getFileById(id).getName(); return id; } catch (e) { /* файл удалили — создаём заново */ }
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(GCNT_LOGO_BASE64),
    'image/png', 'logo-gcnt-90let.png');
  var file = DriveApp.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  props.setProperty('GCNT_LOGO_FILE_ID', file.getId());
  return file.getId();
}

function logoDataUrl() {
  return 'https://drive.google.com/thumbnail?id=' + logoImageFileId_() + '&sz=w400';
}

/** Диагностика логотипа: Выполнить → logoCheck, посмотреть журнал. */
function logoCheck() {
  var id = logoImageFileId_();
  Logger.log('ДИАГНОСТИКА логотипа: файл = ' + id +
    '; ссылка = https://drive.google.com/thumbnail?id=' + id + '&sz=w400');
  return id;
}

function testLogoAccess() {
  var fileId = '1YdQe9b0QCbEhjiNXGzK8NnuwktXZZFjm';

  var file = DriveApp.getFileById(fileId);
  var blob = file.getBlob();

  Logger.log('Название файла: ' + file.getName());
  Logger.log('Тип изображения: ' + blob.getContentType());
  Logger.log('Размер файла: ' + blob.getBytes().length + ' байт');

  return 'Логотип доступен';
}

/**
 * Первичная настройка приложения. Запускается один раз из редактора
 * Apps Script: Выполнить → setup. Создаёт листы приложения внутри
 * общей таблицы, заносит справочники и импортирует мероприятия
 * из исходного списка (лист с колонками Название / Дата начала …).
 */
function setup() {
  var ss = storeOpen(); // создаёт листы приложения внутри таблицы
  seedBase_();          // настройки, категории, подразделения
  var imported = importSheetEvents_();
  Logger.log('Готово. Импортировано мероприятий: ' + imported);
  return 'Импортировано мероприятий: ' + imported;
}

/**
 * Разовый импорт мероприятий из исходного списка. Лист ищется по
 * колонкам «Название» и «Дата начала». Повторный запуск безопасен:
 * мероприятия с теми же названием и датой не дублируются.
 */
function importSheetEvents_() {
  var ss = storeOpen();
  var list = null;
  ss.getSheets().forEach(function (sh) {
    if (list) return;
    try {
      var head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].join('|');
      Logger.log('лист "' + sh.getName() + '": заголовки = ' + head.slice(0, 120));
      if (head.indexOf('Название') !== -1 && head.indexOf('Дата начала') !== -1) list = sh;
    } catch (e) { /* пустые листы пропускаем */ }
  });
  if (!list) {
    Logger.log('ДИАГНОСТИКА: исходный список (Название/Дата начала) не найден.');
    return 0;
  }

  var rows = list.getRange(2, 1, Math.max(1, list.getLastRow() - 1), list.getLastColumn())
    .getValues();
  var header = list.getRange(1, 1, 1, list.getLastColumn()).getValues()[0];
  var col = {};
  header.forEach(function (h, i) { col[String(h)] = i; });

  var existing = {};
  storeRows_('Events').forEach(function (e) {
    existing[String(e.Name).trim() + '|' + String(e.StartsAt).slice(0, 10)] = 1;
  });
  Logger.log('ДИАГНОСТИКА: строк в исходном списке = ' + rows.length +
    '; мероприятий уже в базе = ' + Object.keys(existing).length +
    '; пример ячейки даты = ' + JSON.stringify(rows[0] && rows[0][col['Дата начала']]));

  // Дата в листе может храниться и объектом даты, и текстом «2027-02-26».
  function dateStr_(v) {
    if (v instanceof Date) {
      return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    var m = /(\d{4}-\d{2}-\d{2})/.exec(String(v || '').trim());
    return m ? m[1] : '';
  }

  var added = 0;
  rows.forEach(function (r) {
    var name = String(r[col['Название']] || '').trim();
    var d1 = dateStr_(r[col['Дата начала']]);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(d1)) return;
    var key = name + '|' + d1;
    if (existing[key]) return;

    var d2 = dateStr_(r[col['Дата окончания']]) || d1;
    var id = nextId_('Events', 'EVT');
    var stamp = new Date().toISOString();
    storeAppend_('Events', {
      'ID': id, 'Name': name,
      'NameNorm': name.toLowerCase(), 'Type': 'Плановое мероприятие',
      'Category': 'Плановое мероприятие',
      'StartsAt': d1 + 'T10:00:00', 'EndsAt': d2 + 'T23:59:00',
      'VenueText': String(r[col['Место проведения']] || '').trim(),
      'ResponsibleUserId': '',
      'ResponsibleName': String(r[col['Ответственный']] || '').trim(),
      'DivisionId': ensureDivision_(String(r[col['Подразделение']] || '').trim()),
      'Status': 'Запланировано',
      'Description': '', 'Format': 'очный', 'Note': '', 'UnplannedReason': '',
      'Version': 1, 'CreatedAt': stamp, 'CreatedBy': 'import',
      'UpdatedAt': stamp, 'UpdatedBy': 'import', 'DeletedAt': ''
    });
    // Сотрудники — по фамилиям из списка (через запятую), без аккаунтов.
    String(r[col['Сотрудники учреждения']] || '')
      .split(/[,;]+/).forEach(function (n) {
        var fullName = n.trim();
        if (!fullName) return;
        var pid = 'NAME-' + (fullName.toLowerCase().replace(/[^a-zа-яё]+/gi, '-') || added);
        storeAppend_('EventParticipants', {
          'ID': 'PRT-' + id.slice(-4) + '-' + ('00' + (added + 1)).slice(-2),
          'EventId': id, 'UserId': pid, 'ParticipantRole': '', 'Confirmed': false,
          'Note': fullName, 'CreatedAt': stamp, 'DeletedAt': ''
        });
      });
    existing[key] = 1;
    added++;
  });
  return added;
}

/** Находит подразделение по названию или создаёт его. */
function ensureDivision_(name) {
  if (!name) return '';
  var found = storeRows_('Divisions').filter(function (d) {
    return !d.DeletedAt && String(d.Name).trim() === name; })[0];
  if (found) return String(found.ID);
  var type = name.indexOf('Сектор') === 0 ? 'Сектор'
    : (name.indexOf('Ансамбль') === 0 ? 'Творческий коллектив' : 'Отдел');
  var id = nextId_('Divisions', 'DIV');
  storeAppend_('Divisions', { 'ID': id, 'Name': name, 'Type': type,
    'Head': '', 'Phone': '', 'Email': '', 'IsActive': true, 'Note': '', 'DeletedAt': '' });
  return id;
}

