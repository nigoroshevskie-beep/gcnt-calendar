/**
 * ГЦНТ (GAS) — пользователи, подразделения, сотрудники (этап 5.3 логика).
 * Тоже под Lock для записей; матрица сохранена.
 */

/* ===== Пользователи (админ) ===== */
function usersList_(actor, query) {
  return storeRows_('Users')
    .filter(function (u) { return !u.DeletedAt; })
    .filter(function (u) {
      if (query && query.search) {
        var s = String(query.search).toLowerCase();
        if ((String(u.FullName) + ' ' + String(u.Email)).toLowerCase().indexOf(s) === -1) return false;
      }
      if (query && query.role && u.Role !== query.role) return false;
      if (query && query.status && u.Status !== query.status) return false;
      return true;
    })
    .map(function (u) {
      return { id: String(u.ID), fullName: u.FullName, email: String(u.Email).toLowerCase(),
        role: u.Role, status: u.Status, divisionId: u.DivisionId,
        division: divisionName_(u.DivisionId), employeeId: employeeIdByUser_(u.ID),
        addedAt: u.AddedAt, lastLoginAt: u.LastLoginAt };
    });
}
function employeeIdByUser_(userId) {
  var e = storeRows_('Employees').filter(function (r) {
    return r.UserId && String(r.UserId) === String(userId) && !r.DeletedAt; })[0];
  return e ? String(e.ID) : '';
}

function usersCreate_(actor, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Users');
    var fullName = String(payload.fullName || '').trim();
    var email = String(payload.email || '').trim().toLowerCase();
    if (fullName.length < 2 || email.indexOf('@') < 1) {
      throw err('Укажите ФИО и корректный email.', 400);
    }
    var role = String(payload.role || '');
    var roles = ['Администратор', 'Руководитель', 'Сотрудник'];
    if (roles.indexOf(role) === -1) throw err('Недопустимая роль.', 400);
    var dup = storeRows_('Users').some(function (u) {
      return String(u.Email).toLowerCase() === email && !u.DeletedAt; });
    if (dup) throw err('Пользователь с такой почтой уже зарегистрирован.', 409);
    var id = nextId_('Users', 'USR');
    storeAppend_('Users', { 'ID': id, 'FullName': fullName, 'Email': email,
      'DivisionId': payload.divisionId || '', 'Role': role, 'Status': 'Активен',
      'AddedAt': new Date().toISOString() });
    logAudit_(actor, 'Создание пользователя', 'Учётная запись', id,
      'ФИО: ' + fullName + '; email: ' + email + '; роль: ' + role +
      '; вход — через аккаунт Google (пароль не требуется)');
    return { user: { id: id, fullName: fullName, email: email, role: role } };
  });
}

function activeAdminsCount_() {
  return storeRows_('Users').filter(function (u) {
    return u.Role === 'Администратор' && u.Status === 'Активен' && !u.DeletedAt; }).length;
}
function usersRole_(actor, userId, role) {
  return withLock_(30000, function () {
    storeInvalidate_('Users');
    var target = storeRows_('Users').filter(function (u) {
      return String(u.ID) === String(userId) && !u.DeletedAt; })[0];
    if (!target) throw err('Пользователь не найден.', 404);
    var roles = ['Администратор', 'Руководитель', 'Сотрудник'];
    if (roles.indexOf(role) === -1) throw err('Недопустимая роль.', 400);
    if (String(target.ID) === String(actor.userId)) {
      throw err('Запрещено изменять собственную роль.', 403);
    }
    if (target.Role === 'Администратор' && target.Status === 'Активен'
      && role !== 'Администратор' && activeAdminsCount_() <= 1) {
      throw err('Запрещено: это последний активный администратор.', 403);
    }
    storeUpdateById_('Users', target.ID, { Role: role });
    logAudit_(actor, 'Изменение роли', 'Учётная запись', target.ID, target.Role + ' → ' + role);
    return { ok: true };
  });
}
function usersStatus_(actor, userId, status) {
  return withLock_(30000, function () {
    storeInvalidate_('Users');
    var target = storeRows_('Users').filter(function (u) {
      return String(u.ID) === String(userId) && !u.DeletedAt; })[0];
    if (!target) throw err('Пользователь не найден.', 404);
    if (String(target.ID) === String(actor.userId)) {
      throw err('Запрещено изменять собственный статус.', 403);
    }
    if (target.Role === 'Администратор' && target.Status === 'Активен'
      && status !== 'Активен' && activeAdminsCount_() <= 1) {
      throw err('Запрещено: это последний активный администратор.', 403);
    }
    storeUpdateById_('Users', target.ID, { Status: status });
    logAudit_(actor, status === 'Заблокирован' ? 'Блокировка' : 'Разблокировка',
      'Учётная запись', target.ID, 'Статус: ' + status);
    return { ok: true };
  });
}
function usersUpdate_(actor, id, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Users');
    var target = storeRows_('Users').filter(function (u) {
      return String(u.ID) === String(id) && !u.DeletedAt; })[0];
    if (!target) throw err('Пользователь не найден.', 404);
    var notes = [];
    if ('fullName' in payload) {
      var fullName = String(payload.fullName || '').trim();
      if (fullName.length < 2) throw err('ФИО: от 2 символов.', 400);
      storeUpdateById_('Users', target.ID, { FullName: fullName });
      notes.push('ФИО → ' + fullName);
    }
    if ('divisionId' in payload) {
      storeUpdateById_('Users', target.ID, { DivisionId: payload.divisionId || '' });
      notes.push('подразделение → ' + (payload.divisionId || '(нет)'));
    }
    if ('email' in payload) {
      var email = String(payload.email || '').trim().toLowerCase();
      var dup = storeRows_('Users').some(function (u) {
        return String(u.Email).toLowerCase() === email && String(u.ID) !== String(id)
          && !u.DeletedAt; });
      if (dup) throw err('Эта почта уже занята.', 409);
      storeUpdateById_('Users', target.ID, { Email: email });
      notes.push('email → ' + email);
    }
    if (notes.length) {
      logAudit_(actor, 'Изменение пользователя', 'Учётная запись', target.ID, notes.join('; '));
      return { ok: true };
    }
    throw err('Нет полей для изменения.', 400);
  });
}

/* ===== Подразделения ===== */
function divisionsList_(query) {
  return storeRows_('Divisions')
    .filter(function (d) { return !d.DeletedAt; })
    .filter(function (d) {
      if (query && query.search) {
        return String(d.Name).toLowerCase().indexOf(String(query.search).toLowerCase()) !== -1;
      }
      return true;
    })
    .map(function (d) {
      var emp = storeRows_('Employees').filter(function (e) {
        return String(e.DivisionId) === String(d.ID) && !e.DeletedAt; }).length;
      var evt = storeRows_('Events').filter(function (e) {
        return String(e.DivisionId) === String(d.ID) && !e.DeletedAt; }).length;
      return { id: String(d.ID), name: d.Name, type: d.Type, is_active: !!d.IsActive,
        employees_count: emp, events_count: evt };
    });
}
function divisionsCreate_(actor, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Divisions');
    var name = String(payload.name || '').trim();
    var type = String(payload.type || '');
    var types = ['Отдел', 'Сектор', 'Творческий коллектив'];
    if (name.length < 3 || types.indexOf(type) === -1) {
      throw err('Название (3+ символа) и корректный тип обязательны.', 400);
    }
    var dup = storeRows_('Divisions').some(function (d) {
      return String(d.Name) === name && !d.DeletedAt; });
    if (dup) throw err('Подразделение с таким названием уже есть.', 409);
    var id = nextId_('Divisions', 'DIV');
    storeAppend_('Divisions', { 'ID': id, 'Name': name, 'Type': type, 'IsActive': true });
    logAudit_(actor, 'Создание подразделения', 'Подразделение', id, name + ' (тип ' + type + ')');
    return { id: id, name: name, type: type };
  });
}
function divisionsUpdate_(actor, id, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Divisions');
    var target = storeRows_('Divisions').filter(function (d) {
      return String(d.ID) === String(id) && !d.DeletedAt; })[0];
    if (!target) throw err('Подразделение не найдено.', 404);
    var notes = [];
    if ('name' in payload) {
      var name = String(payload.name || '').trim();
      var dup = storeRows_('Divisions').some(function (d) {
        return String(d.Name) === name && String(d.ID) !== String(id) && !d.DeletedAt; });
      if (dup) throw err('Подразделение с таким названием уже существует.', 409);
      storeUpdateById_('Divisions', target.ID, { Name: name });
      notes.push('название → ' + name);
    }
    if ('isActive' in payload) {
      storeUpdateById_('Divisions', target.ID, { IsActive: !!payload.isActive });
      notes.push('статус → ' + (payload.isActive ? 'активно' : 'неактивно'));
    }
    if (notes.length) {
      logAudit_(actor, 'Изменение подразделения', 'Подразделение', target.ID, notes.join('; '));
      return { ok: true };
    }
    throw err('Нет полей для изменения.', 400);
  });
}
function divisionsDelete_(actor, id) {
  return withLock_(30000, function () {
    storeInvalidate_('Divisions'); storeInvalidate_('Employees'); storeInvalidate_('Events');
    var target = storeRows_('Divisions').filter(function (d) {
      return String(d.ID) === String(id) && !d.DeletedAt; })[0];
    if (!target) throw err('Подразделение не найдено.', 404);
    var linked = storeRows_('Employees').filter(function (e) {
      return String(e.DivisionId) === String(id) && !e.DeletedAt; }).length;
    var linkedE = storeRows_('Events').filter(function (e) {
      return String(e.DivisionId) === String(id) && !e.DeletedAt; }).length;
    if (linked > 0 || linkedE > 0) {
      throw err('Подразделение связано с записями: сотрудников ' + linked +
        ', мероприятий ' + linkedE + '. Удаление запрещено; используйте изменение статуса активности.', 409);
    }
    storeSoftDelete_('Divisions', target.ID);
    logAudit_(actor, 'Удаление подразделения', 'Подразделение', target.ID,
      target.Name + ' (мягкое удаление, без нарушения связей)');
    return { ok: true };
  });
}

/* ===== Сотрудники ===== */
function employeesList_(query) {
  return storeRows_('Employees')
    .filter(function (e) { return !e.DeletedAt; })
    .filter(function (e) {
      if (query && query.divisionId) return String(e.DivisionId) === String(query.divisionId);
      return true;
    })
    .filter(function (e) {
      if (query && query.search) {
        var s = String(query.search).toLowerCase();
        return (String(e.FullName) + ' ' + String(e.Position || '')).toLowerCase().indexOf(s) !== -1;
      }
      return true;
    })
    .map(function (e) {
      var link = { linked_user_id: '', linked_user_name: '', linked_user_role: '', linked_user_status: '' };
      if (e.UserId) {
        var u = storeRows_('Users').filter(function (u2) {
          return String(u2.ID) === String(e.UserId); })[0];
        if (u) {
          link.linked_user_id = String(e.UserId);
          link.linked_user_name = u.FullName || '';
          link.linked_user_role = u.Role || '';
          link.linked_user_status = u.Status || '';
        }
      }
      return {
        id: String(e.ID), full_name: e.FullName, position: e.Position || '',
        division_id: e.DivisionId || '', division: divisionName_(e.DivisionId),
        email: e.Email || '', phone: e.Phone || '', is_active: !!e.IsActive,
        note: e.Note || '', linked_user_id: link.linked_user_id,
        linked_user_name: link.linked_user_name,
        linked_user_role: link.linked_user_role,
        linked_user_status: link.linked_user_status
      };
    });
}

function employeesCreate_(actor, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Employees');
    var fullName = String(payload.fullName || '').trim();
    if (fullName.length < 2) throw err('ФИО сотрудника: минимум 2 символа.', 400);
    var divId = payload.divisionId || '';
    if (divId) {
      var d = storeRows_('Divisions').filter(function (d2) {
        return String(d2.ID) === String(divId) && !d2.DeletedAt; })[0];
      if (!d) throw err('Указанное подразделение не найдено.', 400);
    }
    var dup = storeRows_('Employees').some(function (e) {
      return String(e.FullName) === fullName && String(e.DivisionId || '') === String(divId)
        && !e.DeletedAt; });
    if (dup) throw err('Сотрудник с таким ФИО уже есть в этом подразделении.', 409);
    var userId = String(payload.userId || '').trim();
    if (userId) {
      var uExists = storeRows_('Users').filter(function (u) {
        return String(u.ID) === userId && !u.DeletedAt; })[0];
      if (!uExists) throw err('Указанная учётная запись не найдена.', 400);
      var linked = storeRows_('Employees').some(function (e) {
        return e.UserId && String(e.UserId) === userId && !e.DeletedAt; });
      if (linked) throw err('Эта учётная запись уже связана с другим сотрудником.', 409);
    }
    var id = nextId_('Employees', 'EMP');
    storeAppend_('Employees', { 'ID': id, 'FullName': fullName,
      'Position': String(payload.position || ''), 'DivisionId': divId,
      'Phone': String(payload.phone || ''), 'Email': String(payload.email || ''),
      'IsActive': true, 'UserId': userId || '', 'Note': String(payload.note || '') });
    logAudit_(actor, 'Создание сотрудника', 'Сотрудник', id,
      fullName + (divId ? '; подразделение ' + divId : '') +
      (userId ? '; связана учётная запись ' + userId : ''));
    return { id: id, fullName: fullName, linkedUserId: userId || '' };
  });
}

function employeesUpdate_(actor, id, payload) {
  return withLock_(30000, function () {
    storeInvalidate_('Employees');
    var target = storeRows_('Employees').filter(function (e) {
      return String(e.ID) === String(id) && !e.DeletedAt; })[0];
    if (!target) throw err('Сотрудник не найден.', 404);
    var notes = [];
    if ('fullName' in payload) {
      var fullName = String(payload.fullName || '').trim();
      if (fullName.length < 2) throw err('ФИО сотрудника: минимум 2 символа.', 400);
      storeUpdateById_('Employees', target.ID, { FullName: fullName });
      notes.push('ФИО → ' + fullName);
    }
    if ('divisionId' in payload) {
      storeUpdateById_('Employees', target.ID, { DivisionId: payload.divisionId || '' });
      notes.push('подразделение → ' + (payload.divisionId || '(нет)'));
    }
    if ('isActive' in payload) {
      storeUpdateById_('Employees', target.ID, { IsActive: !!payload.isActive });
      notes.push('статус → ' + (payload.isActive ? 'активен' : 'неактивен'));
    }
    if ('position' in payload) {
      var position = String(payload.position || '').trim();
      storeUpdateById_('Employees', target.ID, { Position: position });
      notes.push('должность → ' + (position || '(нет)'));
    }
    if ('phone' in payload) {
      var phone = String(payload.phone || '').trim();
      storeUpdateById_('Employees', target.ID, { Phone: phone });
      notes.push('телефон → ' + (phone || '(нет)'));
    }
    if ('email' in payload) {
      var empEmail = String(payload.email || '').trim().toLowerCase();
      if (empEmail && empEmail.indexOf('@') === -1) {
        throw err('Электронная почта сотрудника указана неверно.', 400);
      }
      storeUpdateById_('Employees', target.ID, { Email: empEmail });
      notes.push('email → ' + (empEmail || '(нет)'));
    }
    if (notes.length) {
      logAudit_(actor, 'Изменение сотрудника', 'Сотрудник', target.ID, notes.join('; '));
      return { ok: true };
    }
    throw err('Нет полей для изменения.', 400);
  });
}