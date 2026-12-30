
/**
 * ГЦНТ — Auth.gs
 * Идентификация через Google-аккаунт.
 * Роли и статус пользователя берутся только из листа Users.
 */

function currentUser_() {
  var email = '';

  try {
    email = Session.getActiveUser().getEmail();
  } catch (e) {
    return {
      ok: false,
      status: 401,
      error: 'Не удалось определить аккаунт Google. Откройте приложение под своей учётной записью.'
    };
  }

  if (!email) {
    return {
      ok: false,
      status: 401,
      error: 'Не удалось определить аккаунт Google. Проверьте настройки доступа к приложению.'
    };
  }

  var norm = String(email).trim().toLowerCase();
  var rows;

  try {
    rows = storeRows_('Users');
  } catch (e) {
    console.error('currentUser_: ' + e.message);
    return {
      ok: false,
      status: 500,
      error: 'Не удалось проверить учётную запись. Повторите попытку позже.'
    };
  }

  var found = rows.filter(function (r) {
    return String(r.Email || '').trim().toLowerCase() === norm &&
      !r.DeletedAt;
  })[0];

  if (!found) {
    logAudit_(null, 'Вход отклонён', 'Учётная запись', norm,
      'Не зарегистрирован (email ' + norm + ')');

    return {
      ok: false,
      status: 401,
      notRegistered: true,
      error: 'Учётная запись не зарегистрирована. Обратитесь к администратору.'
    };
  }

  if (String(found.Status) !== 'Активен') {
    logAudit_(null, 'Вход отклонён', 'Учётная запись', found.ID,
      'Статус: ' + found.Status);

    return {
      ok: false,
      status: 403,
      blocked: true,
      error: 'Учётная запись заблокирована. Обратитесь к администратору.'
    };
  }

  return {
    ok: true,
    user: {
      userId: String(found.ID),
      email: norm,
      fullName: String(found.FullName || ''),
      role: String(found.Role || ''),
      divisionId: found.DivisionId || null,
      mustChangePassword: false
    }
  };
}

/** Серверная проверка роли. */
function requireRole_(user, roles) {
  if (!user) {
    var authError = new Error('Требуется вход в систему.');
    authError.status = 401;
    throw authError;
  }

  if (roles !== 'ALL' && roles.indexOf(user.role) === -1) {
    logAudit_(user, 'Доступ отклонён', 'Функционал', '',
      'Роль «' + user.role + '» не имеет полномочий.');

    var roleError = new Error('Недостаточно полномочий.');
    roleError.status = 403;
    throw roleError;
  }

  return user;
}

/** Записывает первый вход пользователя за календарный день. */
function logFirstEntryIfNeeded_(dateString, actor) {
  if (!actor) return;

  var key = String(dateString || '');
  var log = storeRows_('AuditLog');

  var exists = log.some(function (r) {
    return r.Event === 'Вход' &&
      String(r.ActorEmail || '').toLowerCase() === actor.email &&
      String(r.ObjectId || '') === key;
  });

  if (!exists) {
    logAudit_(actor, 'Вход', 'Учётная запись', actor.userId,
      'Вход через аккаунт Google (' + key + ')');

    storeUpdateById_('Users', actor.userId, {
      LastLoginAt: new Date().toISOString()
    });
  }
}

/** Журнал аудита. */
function logAudit_(actor, event, objectType, objectId, description, details) {
  try {
    storeAppend_('AuditLog', {
      ID: nextId_('AuditLog', 'AUD'),
      At: new Date().toISOString(),
      ActorEmail: actor ? actor.email : 'система',
      ActorRole: actor ? actor.role : '',
      Event: event || '',
      ObjectType: objectType || '',
      ObjectId: objectId || '',
      Description: description || '',
      Details: details ? JSON.stringify(details) : ''
    });
  } catch (e) {
    console.error('audit: не удалось записать: ' + e.message);
  }
}
