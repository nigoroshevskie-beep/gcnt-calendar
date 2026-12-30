/**
 * ГЦНТ (GAS) — отчёты, журнал, справочники, настройки (этап 5.6 логика).
 * Агрегации — в памяти на пакетном чтении (ТЗ §8: без поячеечных обращений).
 */

/* ===== Отчёты ===== */
function reportSummary_(user, query) {
  query = query || {};
  var rows = storeRows_('Events').filter(function (e) { return !e.DeletedAt; });
  if (user.role === 'Руководитель') {
    rows = rows.filter(function (e) { return e.DivisionId === user.divisionId; });
  }
  if (query.divisionId) rows = rows.filter(function (e) { return e.DivisionId === query.divisionId; });
  if (query.category) rows = rows.filter(function (e) { return e.Category === query.category; });
  if (query.status) rows = rows.filter(function (e) { return e.Status === query.status; });
  if (query.responsibleUserId) rows = rows.filter(function (e) { return e.ResponsibleUserId === query.responsibleUserId; });
  if (query.year) rows = rows.filter(function (e) { return String(e.StartsAt || '').slice(0, 4) === String(query.year); });
  if (query.month) {
    var mm = ('0' + parseInt(query.month, 10)).slice(-2);
    rows = rows.filter(function (e) { return String(e.StartsAt || '').slice(5, 7) === mm; });
  }
  if (query.dateFrom) rows = rows.filter(function (e) { return (e.StartsAt || '') >= String(query.dateFrom); });
  if (query.dateTo) rows = rows.filter(function (e) { return (e.StartsAt || '') <= String(query.dateTo); });

  var statuses = {};
  var byCategory = {};
  var byDivision = {};
  var byDivisionType = {};
  var byResponsible = {};
  var byMonth = {};
  rows.forEach(function (r) {
    statuses[r.Status] = (statuses[r.Status] || 0) + 1;
    byCategory[r.Category] = (byCategory[r.Category] || 0) + 1;
    var dName = divisionName_(r.DivisionId) || '(нет подразделения)';
    var dType = divisionType_(r.DivisionId) || '(нет)';
    byDivision[dName] = (byDivision[dName] || 0) + 1;
    byDivisionType[dType] = (byDivisionType[dType] || 0) + 1;
    if (r.StartsAt) {
      var key = String(r.StartsAt).slice(0, 7);
      byMonth[key] = (byMonth[key] || 0) + 1;
    }
    if (r.ResponsibleUserId) {
      var nm = userName_(r.ResponsibleUserId) || r.ResponsibleUserId;
      byResponsible[r.ResponsibleUserId] = { name: nm, n: (byResponsible[r.ResponsibleUserId] ? byResponsible[r.ResponsibleUserId].n : 0) + 1 };
    }
  });
  var byParticipant = {};
  storeRows_('EventParticipants').forEach(function (p) {
    if (p.DeletedAt) return;
    var ev = storeRows_('Events').filter(function (e) {
      return String(e.ID) === String(p.EventId) && !e.DeletedAt; })[0];
    if (!ev) return;
    if (query.year && String(ev.StartsAt).slice(0, 4) !== String(query.year)) return;
    var key = String(p.UserId);
    byParticipant[key] = (byParticipant[key] || 0) + 1;
  });
  return {
    total: rows.length,
    statuses: statuses,
    byCategory: Object.keys(byCategory).map(function (k) { return { category: k, n: byCategory[k] }; }),
    byDivision: Object.keys(byDivision).map(function (k) {
      var idMatch = storeRows_('Divisions').filter(function (d) {
        return String(d.Name) === k; })[0];
      return { division: k, n: byDivision[k],
        type: idMatch ? String(idMatch.Type) : '' };
    }),
    byDivisionType: Object.keys(byDivisionType).map(function (k) { return { type: k, n: byDivisionType[k] }; }),
    byResponsible: Object.keys(byResponsible).map(function (k) {
      return { id: k, full_name: byResponsible[k].name, n: byResponsible[k].n };
    }),
    byParticipant: Object.keys(byParticipant).map(function (k) {
      return { id: k, full_name: userName_(k) || k, n: byParticipant[k] };
    }),
    byMonth: Object.keys(byMonth).sort().map(function (k) { return { month: k, n: byMonth[k] }; }),
  };
}

/** CSV-выгрузка (shim — Blob-скачивание). */
function eventsCsv_(user, query) {
  var list = eventsList_(user, Object.assign({}, query, { limit: 100, page: 1 }));
  var rows = [['ID', 'Название', 'Тип', 'Категория', 'Статус', 'Начало',
    'Окончание', 'Формат', 'Подразделение', 'Площадка', 'Ответственный', 'Примечание']];
  list.items.forEach(function (e) {
    rows.push([e.id, e.name, e.type, e.category, e.status,
      String(e.starts_at).slice(0, 16).replace('T', ' '),
      String(e.ends_at).slice(0, 16).replace('T', ' '),
      e.format, e.division, e.venue, e.responsible_name, e.note]);
  });
  var csv = rows.map(function (r) {
    return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';');
  }).join('\r\n');
  return '' + csv;
}

/* ===== Журнал (read-only существующего AuditLog) ===== */
function journal_(user, query) {
  query = query || {};
  var limit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 200);
  var page = Math.max(parseInt(query.page, 10) || 1, 1);
  var rows = storeRows_('AuditLog');
  var eventNames = {};
  storeRows_('Events').forEach(function (e) {
    eventNames[String(e.ID)] = e.Name;
  });
  var filtered = rows.filter(function (r) {
    if (user.role === 'Руководитель') {
      if (r.ObjectType !== 'Мероприятие') return false;
      var ev = storeRows_('Events').filter(function (e) {
        return String(e.ID) === String(r.ObjectId); })[0];
      if (!ev || ev.DivisionId !== user.divisionId) return false;
    }
    if (query.actor && String(r.ActorEmail).toLowerCase() !== String(query.actor).toLowerCase()) return false;
    if (query.eventType && r.Event !== query.eventType) return false;
    if (query.objectId && String(r.ObjectId) !== String(query.objectId)) return false;
    if (query.dateFrom && String(r.At) < String(query.dateFrom)) return false;
    if (query.dateTo && String(r.At) > String(query.dateTo)) return false;
    return true;
  });
  filtered.sort(function (a, b) {
    var va = String(a.At); var vb = String(b.At);
    return va < vb ? 1 : va > vb ? -1 : 0;
  });
  var total = filtered.length;
  var slice = filtered.slice((page - 1) * limit, page * limit);
  return {
    total: total, page: page, limit: limit,
    entries: slice.map(function (r) {
      var changes = null;
      try {
        if (r.Details && typeof r.Details === 'string' && r.Details.indexOf('{') === 0) {
          var d = JSON.parse(r.Details);
          if (d && Array.isArray(d.changes)) changes = d.changes;
        } else if (r.Details && typeof r.Details === 'object') {
          if (Array.isArray(r.Details.changes)) changes = r.Details.changes;
        }
      } catch (_) { changes = null; }
      void eventNames;
      return {
        id: String(r.ID), at: r.At, actor: r.ActorEmail, actorRole: r.ActorRole,
        action: r.Event, objectType: r.ObjectType, objectId: String(r.ObjectId),
        eventName: eventNames[String(r.ObjectId)] || '',
        description: r.Description, changes: changes,
      };
    }),
  };
}

/* ===== Справочники (settings) ===== */
function directoryList_(actor, category) {
  return storeRows_('Directory')
    .filter(function (d) {
      return d.Category === category && !d.DeletedAt; })
    .map(function (d) {
      var linked = storeRows_('Events').filter(function (e) {
        return !e.DeletedAt && e.Category === d.Value; }).length;
      return { id: String(d.ID), category: d.Category, value: String(d.Value),
        sort_order: Number(d.SortOrder || 0), is_active: !!d.IsActive,
        linked_events: linked };
    });
}
function directoryCreate_(actor, category, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Directory');
    assertDirectoryCategory_(category);
    var value = String(payload && payload.value || '').trim();
    if (value.length < 2 || value.length > 150) throw err('Значение списка: от 2 до 150 символов.', 400);
    var dup = storeRows_('Directory').some(function (d) {
      return d.Category === category && String(d.Value) === value && !d.DeletedAt; });
    if (dup) throw err('Такое значение уже есть.', 409);
    var id = nextId_('Directory', 'REF');
    var maxSort = 0;
    storeRows_('Directory').forEach(function (d) {
      if (d.Category === category && !d.DeletedAt) maxSort = Math.max(maxSort, Number(d.SortOrder || 0));
    });
    storeAppend_('Directory', { 'ID': id, 'Category': category, 'Value': value,
      'SortOrder': maxSort + 1, 'IsActive': true });
    logAudit_(actor, 'Создание значения справочника', 'Справочник', id,
      category + ': «' + value + '»');
    return { id: id };
  });
}
function directoryUpdate_(actor, category, id, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Directory');
    assertDirectoryCategory_(category);
    var target = storeRows_('Directory').filter(function (d) {
      return String(d.ID) === String(id) && d.Category === category && !d.DeletedAt; })[0];
    if (!target) throw err('Значение не найдено.', 404);
    var notes = [];
    if (payload && 'value' in payload) {
      var value = String(payload.value || '').trim();
      if (value.length < 2 || value.length > 150) throw err('Значение списка: от 2 до 150 символов.', 400);
      var dup = storeRows_('Directory').some(function (d) {
        return d.Category === category && String(d.Value) === value
          && String(d.ID) !== String(id) && !d.DeletedAt; });
      if (dup) throw err('Такое значение уже есть.', 409);
      storeUpdateById_('Directory', target.ID, { Value: value });
      notes.push('значение → «' + value + '»');
    }
    if (payload && 'isActive' in payload) {
      storeUpdateById_('Directory', target.ID, { IsActive: !!payload.isActive });
      notes.push('активность → ' + (payload.isActive ? 'да' : 'нет'));
    }
    if (notes.length) {
      logAudit_(actor, 'Изменение значения справочника', 'Справочник', target.ID,
        category + ': ' + notes.join('; '));
      return { ok: true };
    }
    throw err('Нет полей для изменения.', 400);
  });
}
function directoryDelete_(actor, category, id) {
  return withLock_(30000, function () {
    storeInvalidate_('Directory');
    assertDirectoryCategory_(category);
    var target = storeRows_('Directory').filter(function (d) {
      return String(d.ID) === String(id) && d.Category === category && !d.DeletedAt; })[0];
    if (!target) throw err('Значение не найдено.', 404);
    var linked = storeRows_('Events').filter(function (e) {
      return !e.DeletedAt && e.Category === String(target.Value); }).length;
    if (linked > 0) {
      throw err('На это значение ссылаются мероприятия: ' + linked +
        '. Доступно только изменение активности.', 409);
    }
    storeSoftDelete_('Directory', target.ID);
    logAudit_(actor, 'Удаление значения справочника', 'Справочник', target.ID,
      category + ': «' + target.Value + '» (мягкое, связей нет)');
    return { ok: true };
  });
}
function assertDirectoryCategory_(category) {
  var allowed = ['Категория мероприятия'];
  if (allowed.indexOf(category) === -1) {
    throw err('Управление этим списком не предусмотрено: ' + category, 403);
  }
}

/* ===== Настройки ===== */
function settingsList_() {
  return storeRows_('Settings').map(function (r) {
    return { key: r.Key, value: String(r.Value), description: r.Description };
  });
}