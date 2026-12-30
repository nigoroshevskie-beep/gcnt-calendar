/**
 * ГЦНТ (GAS) — EventsUsersEtc.gs (эта 5.8.3).
 * Перенос серверной логики этапов 5.2–5.4: мероприятия, участники,
 * пользователи, подразделения, сотрудники. Формат данных и правила —
 * 1:1 к Node-версии; занятость — под LockService (вся критическая
 * секция), компенсация при частичной ошибке записи.
 */

var EVENT_STATUSES = ['Черновик', 'Запланировано', 'В подготовке',
  'Проведено', 'Перенесено', 'Отменено'];
var BLOCKING_STATUSES = ['Запланировано', 'В подготовке'];
var CATEGORY_DIR = 'Категория мероприятия';
var UNPLANNED_VALUE = 'Внеплановое мероприятие';

function normalizeName_(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}
function normalizeWhen_(value) {
  if (value == null || value === '') return '';
  var s = String(value).trim();
  var m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/.exec(s);
  if (m) return m[1] + ':00' + '+07:00'; // часовой пояс Красноярска
  m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?:$|:\d{2})([+-]\d{2}:?\d{0,2})?$/.exec(s.replace(/(\d{2})([+-]\d{2})$/, '$1$2'));
  if (m) return m[1] + (m[2] ? (m[2].length === 3 ? m[2] + ':00' : m[2]) : '+07:00');
  return s;
}
function isoEvent_(row) {
  return {
    id: String(row['ID'] || ''),
    name: row['Name'] || '', type: row['Type'] || '', category: row['Category'] || '',
    starts_at: row['StartsAt'] || '', ends_at: row['EndsAt'] || '',
    venue: row['VenueText'] || '', responsible_user_id: row['ResponsibleUserId'] || '',
    // Ответственный может быть записан по-старинке строкой (импорт из таблицы),
    // тогда показываем текст, а не ищем аккаунт пользователя.
    responsible_name: row['ResponsibleName'] || userName_(row['ResponsibleUserId']),
    division_id: row['DivisionId'] || '', division: divisionName_(row['DivisionId']),
    status: row['Status'] || '', description: row['Description'] || '',
    format: row['Format'] || '', note: row['Note'] || '',
    unplanned_reason: row['UnplannedReason'] || '',
    version: Number(row['Version'] || 1),
    created_at: row['CreatedAt'] || '', created_by: row['CreatedBy'] || '',
    updated_at: row['UpdatedAt'] || '', updated_by: row['UpdatedBy'] || '',
    deleted_at: row['DeletedAt'] || '',
  };
}
function userName_(id) {
  if (!id) return '';
  var u = storeRows_('Users').filter(function (r) { return String(r['ID']) === String(id); })[0];
  return u ? (u['FullName'] || u['Email'] || '') : '';
}
function divisionName_(id) {
  if (!id) return '';
  var d = storeRows_('Divisions').filter(function (r) { return String(r['ID']) === String(id); })[0];
  return d ? d['Name'] : '';
}

/* ==================== Занятость (заменяет advisory-лок проверкой внутри Lock) ==================== */

function busyConflicts_(userIds, startsAt, endsAt, excludeId) {
  var ids = userIds.slice().sort();
  var newStart = new Date(startsAt || '');
  var newEnd = new Date(endsAt || '');
  var conflicts = [];
  if (isNaN(newStart) || isNaN(newEnd)) return conflicts;
  storeRows_('Events').forEach(function (row) {
    if (row.DeletedAt) return;
    if (BLOCKING_STATUSES.indexOf(String(row.Status)) === -1) return;
    if (excludeId && String(row['ID']) === String(excludeId)) return;
    var s = new Date(row.StartsAt || '');
    var e = new Date(row.EndsAt || '');
    if (isNaN(s) || isNaN(e)) return;
    if (s < newEnd && e > newStart) {
      var involved = { responsible: row.ResponsibleUserId === ids.find(function (i) { return i === row.ResponsibleUserId; }) };
      ids.forEach(function (uid) {
        if (row.ResponsibleUserId !== uid) return;
        if (involved.responsible || row.ResponsibleUserId === uid) {
          conflicts.push({ userId: uid, eventId: row['ID'], name: row.Name,
            startsAt: s.toISOString(), endsAt: e.toISOString(), status: row.Status });
        }
      });
      // Участники этого мероприятия проверяются в participantsConflicts_ ниже.
    }
  });
  var pc = participantsConflicts_(ids, newStart, newEnd, excludeId);
  return conflicts.concat(pc);
}

function participantsConflicts_(userIds, newStart, newEnd, excludeId) {
  var conflicts = [];
  var byEvent = {};
  storeRows_('EventParticipants').forEach(function (p) {
    if (p.DeletedAt) return;
    if (userIds.indexOf(String(p.UserId)) === -1) return;
    byEvent[String(p.EventId)] = String(p.UserId);
  });
  Object.keys(byEvent).forEach(function (eventId) {
    if (excludeId && eventId === String(excludeId)) return;
    var ev = storeRows_('Events').filter(function (r) { return String(r['ID']) === eventId; })[0];
    if (!ev || ev.DeletedAt || BLOCKING_STATUSES.indexOf(String(ev.Status)) === -1) return;
    var s = new Date(ev.StartsAt || '');
    var e = new Date(ev.EndsAt || '');
    if (isNaN(s) || isNaN(e)) return;
    if (s < newEnd && e > newStart) {
      conflicts.push({ userId: byEvent[eventId], eventId: eventId, name: ev.Name,
        startsAt: s.toISOString(), endsAt: e.toISOString(), status: ev.Status });
    }
  });
  return conflicts;
}

/* ==================== Список и карточка ==================== */

function eventsList_(user, query) {
  query = query || {};
  var scopeDivision = user.role === 'Руководитель' ? user.divisionId : null;
  var items = storeRows_('Events')
    .filter(function (r) { return !r.DeletedAt; })
    .filter(function (r) { return !scopeDivision || r.DivisionId === scopeDivision; })
    .filter(function (r) { return !query.search || String(r.Name || '').toLowerCase().indexOf(String(query.search).toLowerCase()) !== -1; })
    .filter(function (r) { return !query.divisionId || r.DivisionId === query.divisionId; })
    .filter(function (r) { return !query.category || r.Category === query.category; })
    .filter(function (r) { return !query.status || r.Status === query.status; })
    .filter(function (r) { return !query.responsibleUserId || r.ResponsibleUserId === query.responsibleUserId; })
    .filter(function (r) { return !query.participantUserId || eventHasParticipant_(r['ID'], query.participantUserId); })
    .filter(function (r) {
      // overlapFrom/overlapTo: мероприятие попадает в период, если оно
      // его пересекает (захватило до начала и продолжается внутри), —
      // это нужно календарю. Без них в период попадает мероприятие,
      // чья дата начала лежит внутри периода, — это список и фильтры.
      if (query.overlapFrom || query.overlapTo) {
        var oStart = new Date(r.StartsAt || '');
        var oEnd = new Date(r.EndsAt || '');
        if (isNaN(oStart) || isNaN(oEnd)) return false;
        if (query.overlapFrom && oEnd < new Date(query.overlapFrom)) return false;
        if (query.overlapTo && oStart > new Date(query.overlapTo)) return false;
        return true;
      }
      if (query.dateFrom) {
        var dFrom = new Date(query.dateFrom);
        var st = new Date(r.StartsAt || '');
        if (isNaN(st) || st < dFrom) return false;
      }
      if (query.dateTo) {
        var dTo = new Date(query.dateTo);
        var st2 = new Date(r.StartsAt || '');
        if (isNaN(st2) || st2 > dTo) return false;
      }
      return true;
    });
  var sortKey = { starts_at: 'StartsAt', name: 'Name', division: 'DivisionId', status: 'Status' }[query.sortBy || 'starts_at'] || 'StartsAt';
  var dir = query.sortDir === 'desc' ? -1 : 1;
  items.sort(function (a, b) {
    var va = String(a[sortKey] || ''); var vb = String(b[sortKey] || '');
    return va < vb ? -dir : va > vb ? dir : 0;
  });
  var limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  var page = Math.max(parseInt(query.page, 10) || 1, 1);
  var offset = (page - 1) * limit;
  return {
    total: items.length, page: page, limit: limit,
    items: items.slice(offset, offset + limit).map(function (row) {
      var e = isoEvent_(row);
      e.participants_count = participantsOf_(row['ID']).length;
      e.division_type = divisionType_(row.DivisionId);
      return e;
    }),
  };
}

function divisionType_(id) {
  var d = storeRows_('Divisions').filter(function (r) { return String(r['ID']) === String(id); })[0];
  return d ? d['Type'] : '';
}
function participantsOf_(eventId) {
  return storeRows_('EventParticipants')
    .filter(function (p) { return !p.DeletedAt && String(p.EventId) === String(eventId); })
    .map(function (p) {
      // Импортированные участники хранятся именем (в Note), без аккаунта.
      var name = userName_(p.UserId) || String(p.Note || '') || String(p.UserId || '');
      return { user_id: p.UserId, full_name: name, email: userEmail_(p.UserId),
        role: userRole_(p.UserId), participant_role: p.ParticipantRole };
    });
}
function userEmail_(id) {
  var ev = storeRows_('Users').filter(function (r) { return String(r['ID']) === String(id); })[0];
  return ev ? ev['Email'] : '';
}
function userRole_(id) {
  var ev = storeRows_('Users').filter(function (r) { return String(r['ID']) === String(id); })[0];
  return ev ? ev['Role'] : '';
}
function eventHasParticipant_(eventId, userId) {
  return storeRows_('EventParticipants').some(function (p) {
    return !p.DeletedAt && String(p.EventId) === String(eventId) && String(p.UserId) === String(userId);
  });
}

function getEvent_(id) {
  var row = storeRows_('Events').filter(function (r) {
    return String(r['ID']) === String(id) && !r.DeletedAt; })[0];
  if (!row) return null;
  var e = isoEvent_(row);
  e.venue_name = e.venue;
  e.division_name = e.division;
  e.participants = participantsOf_(e.id);
  return e;
}

/* ==================== Создание / правка ==================== */

function validate_(payload) {
  var out = {};
  var name = String(payload.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 200) {
    throw err('Укажите название мероприятия (2–200 символов).', 400);
  }
  out.Name = name;
  out.NameNorm = normalizeName_(name);
  var cat = String(payload.category || '').trim();
  if (!cat) throw err('Выберите категорию мероприятия.', 400);
  var okCat = storeRows_('Directory').some(function (d) {
    return d.Category === CATEGORY_DIR && d.Value === cat && d.IsActive && !d.DeletedAt; });
  if (!okCat) throw err('Выбранная категория недоступна в справочнике.', 400);
  out.Category = cat;
  out.Type = String(payload.type || '').slice(0, 80);
  out.Format = String(payload.format || '').slice(0, 80);
  out.Note = String(payload.note || '').slice(0, 1000);
  out.Description = String(payload.description || '').slice(0, 2000);
  var s = normalizeWhen_(payload.startsAt);
  var e = normalizeWhen_(payload.endsAt);
  if (!s || !/^\d{4}-/.test(s)) throw err('Укажите дату и время начала.', 400);
  if (!e || !/^\d{4}-/.test(e)) throw err('Укажите дату и время окончания.', 400);
  var sD = new Date(s);
  var eD = new Date(e);
  if (isNaN(sD) || isNaN(eD)) throw err('Укажите корректные даты и время.', 400);
  if (eD < sD) throw err('Окончание не может быть раньше начала.', 400);
  out.StartsAt = s; out.EndsAt = e;
  var div = storeRows_('Divisions').filter(function (d2) {
    return String(d2['ID']) === String(payload.divisionId || '') && d2.IsActive && !d2.DeletedAt; })[0];
  if (!div) throw err('Выберите действующее подразделение.', 400);
  out.DivisionId = payload.divisionId;
  out.VenueText = String(payload.venue || '').slice(0, 150);
  var resp = storeRows_('Users').filter(function (u) {
    return String(u['ID']) === String(payload.responsibleUserId || '')
      && u.Status === 'Активен' && !u.DeletedAt; })[0];
  if (!resp) throw err('Назначьте действующего ответственного.', 400);
  out.ResponsibleUserId = payload.responsibleUserId;
  var status = String(payload.status || 'Черновик');
  if (EVENT_STATUSES.indexOf(status) === -1) throw err('Недопустимый статус.', 400);
  out.Status = status;
  if (cat === UNPLANNED_VALUE) {
    var reason = String(payload.unplannedReason || '').trim();
    if (reason.length < 3) throw err('Для внепланового мероприятия укажите причину.', 400);
    out.UnplannedReason = reason.slice(0, 500);
  } else out.UnplannedReason = '';
  var ids = Array.isArray(payload.participants) ? payload.participants.slice() : [];
  var uniq = [];
  ids.forEach(function (id) {
    var v = String(id).trim();
    if (v && uniq.indexOf(v) === -1) uniq.push(v);
  });
  uniq.forEach(function (uid) {
    var u = storeRows_('Users').filter(function (u2) {
      return String(u2['ID']) === uid && u2.Status === 'Активен' && !u2.DeletedAt; })[0];
    if (!u) throw err('Участник ' + uid + ' отсутствует или не активен.', 400);
  });
  uniq.sort();
  out.participants = uniq;
  return out;
}

function err(message, status, extra) {
  var e = new Error(message);
  e.status = status || 400;
  e.extra = extra || {};
  return e;
}

/** Серверная ролевая проверка для операций с мероприятиями (матрица 5.2). */
var EDITOR_ROLES_ = ['Администратор', 'Руководитель'];
function requireEventEditor_(user) {
  if (!user) {
    throw err('Требуется вход в систему.', 401);
  }
  if (EDITOR_ROLES_.indexOf(user.role) === -1) {
    logAudit_(user, 'Доступ отклонён', 'Мероприятия', '',
      'Роль «' + user.role + '» не имеет полномочий');
    throw err('Недостаточно полномочий для изменения мероприятий.', 403);
  }
}

/** Создание: вся критическая секция под Lock (ТЗ §6). */
function eventsCreate_(user, payload, flags) {
  return withLock_(30000, function () {
    requireEventEditor_(user);
    storeInvalidate_('Events'); storeInvalidate_('EventParticipants');
    var data = validate_(payload);
    if (user.role === 'Руководитель' && data.DivisionId !== user.divisionId) {
      throw err('Руководитель создаёт мероприятия только своего подразделения.', 403);
    }
    var dups = findDuplicates_(data.Name, data.StartsAt, '');
    if (dups.length && !flags.confirmDuplicate) {
      throw err('Найдено похожее мероприятие (совпадают название и дата начала). Проверьте существующую запись или подтвердите создание.', 409, { kind: 'duplicate', duplicates: dups });
    }
    var conflicts = busyConflicts_([data.ResponsibleUserId].concat(data.participants),
      data.StartsAt, data.EndsAt, '');
    if (conflicts.length) {
      throw err('Обнаружена занятость сотрудника на пересекающийся период. Проверьте список конфликтов и измените состав сотрудников или период.', 409, { kind: 'busy', conflicts });
    }
    var id = nextId_('Events', 'EVT');
    var now = new Date().toISOString();
    storeAppend_('Events', {
      'ID': id, 'Name': data.Name, 'NameNorm': data.NameNorm, 'Type': data.Type,
      'Category': data.Category, 'StartsAt': data.StartsAt, 'EndsAt': data.EndsAt,
      'VenueText': data.VenueText, 'ResponsibleUserId': data.ResponsibleUserId,
      'DivisionId': data.DivisionId, 'Status': data.Status,
      'Description': data.Description, 'Format': data.Format, 'Note': data.Note,
      'UnplannedReason': data.UnplannedReason, 'Version': 1,
      'CreatedAt': now, 'CreatedBy': user.userId,
    });
    var parts = data.participants.map(function (uid) {
      return { 'ID': nextId_('EventParticipants', 'PRT'), 'EventId': id,
        'UserId': uid, 'ParticipantRole': '', 'Confirmed': false,
        'CreatedAt': now, 'DeletedAt': '' };
    });
    storeAppendMany_('EventParticipants', parts);
    logAudit_(user, 'Создание мероприятия', 'Мероприятие', id,
      data.Name + '; ' + data.StartsAt + '…' + data.EndsAt +
      '; ответственный ' + data.ResponsibleUserId + '; сотрудников ' + data.participants.length);
    return { id: id };
  });
}

function findDuplicates_(name, startsAt, excludeId) {
  var norm = normalizeName_(name);
  var day = Utilities.formatDate(new Date(startsAt || ''), 'Asia/Krasnoyarsk', 'yyyy-MM-dd');
  var map = {};
  storeRows_('EventParticipants').forEach(function (p) {
    if (p.DeletedAt) return;
    map[String(p.EventId)] = true;
  });
  return storeRows_('Events')
    .filter(function (r) {
      if (r.DeletedAt) return false;
      if (String(r.NameNorm || normalizeName_(r.Name)) !== norm) return false;
      var rowDay = Utilities.formatDate(new Date(r.StartsAt || ''), 'Asia/Krasnoyarsk', 'yyyy-MM-dd');
      if (rowDay !== day) return false;
      if (excludeId && String(r['ID']) === String(excludeId)) return false;
      return true;
    })
    .map(function (r) {
      return { id: String(r['ID']), name: r.Name, starts_at: r.StartsAt,
        division_id: r.DivisionId };
    });
}

function eventsUpdate_(user, id, payload, flags) {
  return withLock_(30000, function () {
    requireEventEditor_(user);
    storeInvalidate_('Events'); storeInvalidate_('EventParticipants');
    var existing = getEvent_(id);
    if (!existing) throw err('Мероприятие не найдено.', 404);
    assertEditable_(user, existing);
    var ver = parseInt(payload.version, 10);
    if (!Number.isInteger(ver) || ver !== Number(existing.version)) {
      throw err('Карточка изменена другим пользователем. Обновите данные и повторите.', 409, { kind: 'version', currentVersion: existing.version });
    }
    var data = validate_(payload);
    assertDivision_(user, data.DivisionId);
    var dups = findDuplicates_(data.Name, data.StartsAt, existing.id);
    if (dups.length && !flags.confirmDuplicate) {
      throw err('Найдено похожее мероприятие (название и дата начала совпадают). Проверьте существующую запись или подтвердите изменение.', 409, { kind: 'duplicate', duplicates: dups });
    }
    var conflicts = busyConflicts_([data.ResponsibleUserId].concat(data.participants),
      data.StartsAt, data.EndsAt, existing.id);
    if (conflicts.length) {
      throw err('Обнаружена занятость сотрудника на пересекающийся период. Проверьте список конфликтов и измените состав сотрудников или период.', 409, { kind: 'busy', conflicts });
    }
    var now = new Date().toISOString();
    storeUpdateById_('Events', existing.id, {
      Name: data.Name, NameNorm: data.NameNorm, Type: data.Type,
      Category: data.Category, StartsAt: data.StartsAt, EndsAt: data.EndsAt,
      VenueText: data.VenueText, ResponsibleUserId: data.ResponsibleUserId,
      DivisionId: data.DivisionId, Status: data.Status,
      Description: data.Description, Format: data.Format, Note: data.Note,
      UnplannedReason: data.UnplannedReason, Version: Number(existing.version) + 1,
      UpdatedAt: now, UpdatedBy: user.userId,
    });
    syncParticipants_(user, existing.id, data.participants, now);
    logAudit_(user, 'Изменение мероприятия', 'Мероприятие', existing.id,
      'Версия ' + existing.version + ' → ' + (Number(existing.version) + 1) +
      '; полей: ' + diffFields_(existing, data).length,
      { changes: diffFields_(existing, data), ip: '' });
    return { ok: true, version: Number(existing.version) + 1 };
  });
}

function assertEditable_(user, event) {
  if (user.role === 'Администратор') return;
  if (user.role === 'Руководитель') {
    if (!user.divisionId || event.division_id !== user.divisionId) {
      throw err('Мероприятие другого подразделения недоступно для изменения.', 403);
    }
    return;
  }
  throw err('Недостаточно полномочий для изменения мероприятий.', 403);
}
function assertDivision_(user, divisionId) {
  if (user.role === 'Руководитель' && divisionId !== user.divisionId) {
    throw err('Мероприятие не может быть перенесено в другое подразделение.', 403);
  }
}
function diffFields_(existing, data) {
  var map = { Название: [existing.name, data.Name], Тип: [existing.type, data.Type],
    Категория: [existing.category, data.Category],
    'Дата начала': [existing.starts_at, data.StartsAt],
    'Дата окончания': [existing.ends_at, data.EndsAt],
    Площадка: [existing.venue, data.VenueText],
    Формат: [existing.format, data.Format],
    Ответственный: [existing.responsible_user_id, data.ResponsibleUserId],
    Подразделение: [existing.division_id, data.DivisionId],
    Статус: [existing.status, data.Status],
    Описание: [existing.description, data.Description],
    Примечание: [existing.note, data.Note],
    'Причина внепланового': [existing.unplanned_reason, data.UnplannedReason] };
  var out = [];
  Object.keys(map).forEach(function (k) {
    if (String(map[k][0] || '') !== String(map[k][1] || '')) {
      out.push({ field: k, from: String(map[k][0] || ''), to: String(map[k][1] || '') });
    }
  });
  return out;
}

/** Синхронизация участников + компенсация при частичной ошибке (ТЗ §6). */
function syncParticipants_(user, eventId, wanted, now) {
  var existingRows = storeRows_('EventParticipants')
    .filter(function (p) { return !p.DeletedAt && String(p.EventId) === String(eventId); });
  var have = existingRows.map(function (p) { return String(p.UserId); });
  var keep = wanted.slice();
  var toDelete = existingRows.filter(function (p) { return keep.indexOf(String(p.UserId)) === -1; });
  var toAdd = keep.filter(function (uid) { return have.indexOf(uid) === -1; });
  try {
    toDelete.forEach(function (p) {
      storeUpdateById_('EventParticipants', p['ID'], { DeletedAt: new Date().toISOString() });
    });
    var added = toAdd.map(function (uid) {
      return { 'ID': nextId_('EventParticipants', 'PRT'), 'EventId': eventId,
        'UserId': uid, 'ParticipantRole': '', 'Confirmed': false,
        'CreatedAt': now, 'DeletedAt': '' };
    });
    storeAppendMany_('EventParticipants', added);
  } catch (e) {
    // Компенсация: не оставляем наполовину изменённый состав
    // (откатываем только что добавленных участников).
    try {
      added.forEach(function (item) { storeSoftDelete_('EventParticipants', item['ID']); });
    } catch (e2) { console.error('compensate: ' + e2.message); }
    throw e;
  }
}

function eventCancel_(user, id, payload) {
  return withLock_(30000, function () {
    requireEventEditor_(user);
    storeInvalidate_('Events');
    var existing = getEvent_(id);
    if (!existing) throw err('Мероприятие не найдено.', 404);
    assertEditable_(user, existing);
    if (existing.status === 'Отменено') return { ok: true, alreadyCancelled: true };
    var ver = parseInt(payload && payload.version, 10);
    if (!Number.isInteger(ver) || ver !== Number(existing.version)) {
      throw err('Карточка изменена другим пользователем. Обновите данные и повторите.', 409, { kind: 'version', currentVersion: existing.version });
    }
    storeUpdateById_('Events', existing.id, { Status: 'Отменено',
      Version: Number(existing.version) + 1, UpdatedAt: new Date().toISOString(),
      UpdatedBy: user.userId });
    logAudit_(user, 'Отмена мероприятия', 'Мероприятие', existing.id,
      '«' + existing.name + '» отменено',
      { changes: [{ field: 'Статус', from: existing.status, to: 'Отменено' }] });
    return { ok: true };
  });
}

function eventDelete_(user, id) {
  return withLock_(30000, function () {
    storeInvalidate_('Events'); storeInvalidate_('EventParticipants');
    var existing = getEvent_(id);
    if (!existing) throw err('Мероприятие не найдено.', 404);
    if (user.role !== 'Администратор') {
      throw err('Удаление мероприятий доступно только администратору.', 403);
    }
    storeSoftDelete_('Events', existing.id);
    logAudit_(user, 'Мягкое удаление мероприятия', 'Мероприятие', existing.id,
      '«' + existing.name + '» скрыто (данные сохранены)');
    return { ok: true };
  });
}

function eventAddParticipant_(user, id, payload) {
  return withLock_(30000, function () {
    requireEventEditor_(user);
    storeInvalidate_('Events'); storeInvalidate_('EventParticipants');
    var existing = getEvent_(id);
    if (!existing) throw err('Мероприятие не найдено.', 404);
    assertEditable_(user, existing);
    var uid = String(payload && payload.userId || '').trim();
    if (!uid) throw err('Не указан сотрудник.', 400);
    var u = storeRows_('Users').filter(function (r) {
      return String(r['ID']) === uid && r.Status === 'Активен' && !r.DeletedAt; })[0];
    if (!u) throw err('Сотрудник отсутствует или не активен.', 400);
    if (eventHasParticipant_(existing.id, uid)) throw err('Этот сотрудник уже назначен.', 409);
    var conflicts = busyConflicts_([uid], existing.starts_at, existing.ends_at, existing.id);
    if (conflicts.length) {
      throw err('Обнаружена занятость сотрудника на пересекающийся период. Проверьте список конфликтов и измените состав сотрудников или период.', 409, { kind: 'busy', conflicts });
    }
    storeAppend_('EventParticipants', { 'ID': nextId_('EventParticipants', 'PRT'),
      'EventId': existing.id, 'UserId': uid, 'ParticipantRole': '', 'Confirmed': false,
      'CreatedAt': new Date().toISOString(), 'DeletedAt': '' });
    storeUpdateById_('Events', existing.id, { Version: Number(existing.version) + 1,
      UpdatedAt: new Date().toISOString(), UpdatedBy: user.userId });
    logAudit_(user, 'Добавление сотрудника', 'Мероприятие', existing.id,
      'Сотрудник: ' + (u.FullName || uid) + ' (' + uid + ')');
    return { ok: true };
  });
}

function eventRemoveParticipant_(user, id, userId) {
  return withLock_(30000, function () {
    requireEventEditor_(user);
    storeInvalidate_('EventParticipants');
    var existing = getEvent_(id);
    if (!existing) throw err('Мероприятие не найдено.', 404);
    assertEditable_(user, existing);
    var row = storeRows_('EventParticipants').filter(function (p) {
      return !p.DeletedAt && String(p.EventId) === String(id)
        && String(p.UserId) === String(userId); })[0];
    if (!row) throw err('Сотрудник не найден.', 404);
    storeSoftDelete_('EventParticipants', row['ID']);
    storeUpdateById_('Events', existing.id, { Version: Number(existing.version) + 1,
      UpdatedAt: new Date().toISOString(), UpdatedBy: user.userId });
    logAudit_(user, 'Исключение сотрудника', 'Мероприятие', existing.id,
      'Исключён сотрудник: ' + userId);
    return { ok: true };
  });
}
