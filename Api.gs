/**
 * ГЦНТ (GAS) — Api.gs: единый диспетчер маршрутов.
 * Формат ответов идентичен Node-версии; клиентский shim не переписывается.
 * Каждый вызов: идентификация → маршрутная проверка ролей → логика.
 */

var ROUTES = [];
(function initRoutes() {
 
var R = function (method, path, rolesRequired, needsCsrf, handler) {
  ROUTES.push({
    method: method,
    path: path,
    roles: rolesRequired,
    handler: handler,
    writeOperation: !!needsCsrf
  });
};


  /* Авторизация */
  R('GET', '/api/auth/me', null, false, function (user) {
    if (!user) throw notRegistered();
    return { ok: true, user: {
      id: user.userId, fullName: user.fullName, email: user.email,
      role: user.role, mustChangePassword: false } };
  });
  R('POST', '/api/auth/login', null, false, function (user) {
    if (!user) throw notRegistered();
    logFirstEntryIfNeeded_(new Date().toISOString().slice(0, 10), user);
    return { ok: true, user: {
      fullName: user.fullName, email: user.email, role: user.role },
      mustChangePassword: false };
  });

  /* Мероприятия */
  R('GET', /^\/api\/events$/, 'ALL', false, function (user, p) { return eventsList_(user, p.query || {}); });
  R('GET', /^\/api\/events\/preview-conflicts$/, 'ALL', false, function (user, p) {
    return { conflicts: busyConflicts_(
      [ (p.query && p.query.responsibleUserId) || '']
        .concat(String((p.query && p.query.participants) || '').split(',').filter(Boolean))
        .filter(Boolean),
      normalizeWhen_(p.query && p.query.startsAt),
      normalizeWhen_(p.query && p.query.endsAt),
      (p.query && p.query.excludeEventId) || '') };
  });
  R('GET', /^\/api\/events\/check-duplicates$/, 'ALL', false, function (user, p) {
    return { duplicates: findDuplicates_((p.query && p.query.name) || '',
      normalizeWhen_(p.query && p.query.startsAt), (p.query && p.query.excludeEventId) || '') };
  });
  R('GET', /^\/api\/events\/([^/]+)$/, 'ALL', false, function (user, p) {
    var e = getEvent_(p.path[0]);
    if (!e) throw err('Мероприятие не найдено.', 404);
    return { ok: true, event: e };
  });
  R('POST', /^\/api\/events$/, ['Администратор', 'Руководитель'], true, function (user, p) {
    var flags = { confirmDuplicate: !!(p.body && p.body.confirmDuplicate) };
    return { ok: true, id: eventsCreate_(user, p.body || {}, flags).id };
  });
  R('PUT', /^\/api\/events\/([^/]+)$/, ['Администратор', 'Руководитель'], true, function (user, p) {
    var flags = { confirmDuplicate: !!(p.body && p.body.confirmDuplicate) };
    var res = eventsUpdate_(user, p.path[0], p.body || {}, flags);
    return { ok: true, version: res.version };
  });
  R('POST', /^\/api\/events\/([^/]+)\/cancel$/, ['Администратор', 'Руководитель'], true, function (user, p) {
    var res = eventCancel_(user, p.path[0], p.body || {});
    return { ok: true, alreadyCancelled: !!res.alreadyCancelled };
  });
  R('DELETE', /^\/api\/events\/([^/]+)$/, ['Администратор'], true, function (user, p) {
    eventDelete_(user, p.path[0]);
    return { ok: true };
  });
  R('POST', /^\/api\/events\/([^/]+)\/participants$/, ['Администратор', 'Руководитель'], true, function (user, p) {
    eventAddParticipant_(user, p.path[0], p.body || {});
    return { ok: true };
  });
  R('DELETE', /^\/api\/events\/([^/]+)\/participants\/([^/]+)$/, ['Администратор', 'Руководитель'], true, function (user, p) {
    eventRemoveParticipant_(user, p.path[0], p.path[1]);
    return { ok: true };
  });

  /* Административные разделы */
  R('GET', /^\/api\/admin\/users$/, ['Администратор'], false, function (user, p) {
    return { ok: true, users: usersList_(user, p.query || {}) };
  });
  R('POST', /^\/api\/admin\/users$/, ['Администратор'], true, function (user, p) {
    var res = usersCreate_(user, p.body || {});
    // 201 = «создано»: страницы как раз ждут этот код при создании.
    return withStatus({ ok: true, user: res.user,
      tempPassword: null }, 201); // пароль не требуется: вход через Google
  });
  R('PATCH', /^\/api\/admin\/users\/([^/]+)$/, ['Администратор'], true, function (user, p) {
    return usersUpdate_(user, p.path[0], p.body || {});
  });
  R('POST', /^\/api\/admin\/users\/([^/]+)\/role$/, ['Администратор'], true, function (user, p) {
    return usersRole_(user, p.path[0], p.body && p.body.role);
  });
  R('POST', /^\/api\/admin\/users\/([^/]+)\/status$/, ['Администратор'], true, function (user, p) {
    return usersStatus_(user, p.path[0], p.body && p.body.status);
  });
  R('POST', /^\/api\/auth\/admin\/reset-password$/, ['Администратор'], true, function () {
    throw err('Вход выполняется через аккаунт Google; сброс пароля не требуется. ' +
      'Добавьте пользователя в раздел «Пользователи» — он сможет войти своим аккаунтом.', 400);
  });

  R('GET', /^\/api\/admin\/divisions$/, ['Администратор'], false, function (user, p) {
    return { ok: true, divisions: divisionsList_(p.query || {}) };
  });
  R('POST', /^\/api\/admin\/divisions$/, ['Администратор'], true, function (user, p) {
    return withStatus({ ok: true, division: divisionsCreate_(user, p.body || {}) }, 201);
  });
  R('PATCH', /^\/api\/admin\/divisions\/([^/]+)$/, ['Администратор'], true, function (user, p) {
    return divisionsUpdate_(user, p.path[0], p.body || {});
  });
  R('DELETE', /^\/api\/admin\/divisions\/([^/]+)$/, ['Администратор'], true, function (user, p) {
    return divisionsDelete_(user, p.path[0]);
  });

  R('GET', /^\/api\/admin\/employees$/, ['Администратор'], false, function (user, p) {
    return { ok: true, employees: employeesList_(p.query || {}) };
  });
  R('POST', /^\/api\/admin\/employees$/, ['Администратор'], true, function (user, p) {
    var res = employeesCreate_(user, p.body || {});
    return withStatus({ ok: true, employee: res }, 201);
  });
  R('PATCH', /^\/api\/admin\/employees\/([^/]+)$/, ['Администратор'], true, function (user, p) {
    return employeesUpdate_(user, p.path[0], p.body || {});
  });

  /* Отчёты / журнал / справочники / настройки */
  R('GET', /^\/api\/reports\/summary$/, ['Администратор', 'Руководитель'], false, function (user, p) {
    return { ok: true, report: reportSummary_(user, p.query || {}) };
  });
  R('GET', /^\/api\/reports\/events\.csv$/, ['Администратор', 'Руководитель'], false, function (user, p) {
    return { __csv: eventsCsv_(user, p.query || {}) };
  });
  R('GET', /^\/api\/journal$/, ['Администратор', 'Руководитель'], false, function (user, p) {
    var res = journal_(user, p.query || {});
    res.ok = true;
    return res;
  });
  R('GET', /^\/api\/directory\/(.+)$/, 'ALL', false, function (user, p) {
    var rows = storeRows_('Directory')
      .filter(function (d) {
        return d.Category === decodeURIComponent(p.path[0]) && d.IsActive && !d.DeletedAt; })
      .sort(function (a, b) { return Number(a.SortOrder || 0) - Number(b.SortOrder || 0); })
      .map(function (d) { return { id: String(d.ID), value: String(d.Value) }; });
    return { ok: true, category: p.path[0], values: rows };
  });
  R('GET', /^\/api\/admin\/directory\/(.+)$/, ['Администратор'], false, function (user, p) {
    return { ok: true, items: directoryList_(user, decodeURIComponent(p.path[0])) };
  });
  R('POST', /^\/api\/admin\/directory\/(.+)$/, ['Администратор'], true, function (user, p) {
    var res = directoryCreate_(user, decodeURIComponent(p.path[0]), p.body || {});
    return withStatus({ ok: true, id: res.id }, 201);
  });
  R('PATCH', /^\/api\/admin\/directory\/([^/]+)\/(.+)$/, ['Администратор'], true, function (user, p) {
    return directoryUpdate_(user, decodeURIComponent(p.path[0]), p.path[1], p.body || {});
  });
  R('DELETE', /^\/api\/admin\/directory\/([^/]+)\/(.+)$/, ['Администратор'], true, function (user, p) {
    return directoryDelete_(user, decodeURIComponent(p.path[0]), p.path[1]);
  });
})();

function notRegistered() {
  var e = new Error('Учётная запись не зарегистрирована. Обратитесь к администратору.');
  e.status = 401;
  e.extra = { notRegistered: true };
  return e;
}

/**
 * Единая точка входа для google.script.run.apiCall(payload).
 * Порядок: поиск маршрута → идентификация → проверка доступа → обработчик.
 */
function apiCall(payload) {
  payload = payload || {};

  var method = String(payload.method || 'GET').toUpperCase();
  var path = String(payload.path || '');
  var query = payload.query || {};
  var body = payload.body || null;

  // Сначала ищем маршрут.
  var matchedRoute = null;
  var pathParams = [];

  for (var i = 0; i < ROUTES.length; i++) {
    var route = ROUTES[i];

    if (route.method !== method) continue;

    var result = route.path.exec
      ? route.path.exec(path)
      : (route.path === path ? [] : null);

    if (result) {
      matchedRoute = route;
      pathParams = result.slice(1);
      break;
    }
  }

  if (!matchedRoute) {
    return withStatus({
      ok: false,
      error: 'Маршрут не найден.'
    }, 404);
  }

  // Проверяем Google-аккаунт для каждого API-вызова.
  var identity = currentUser_();
  var user = identity.ok ? identity.user : null;

  // /api/auth/me — единственный маршрут без обязательного входа.
  if (matchedRoute.roles === null) {
    if (!identity.ok) {
      var authResponse = {
        ok: false,
        error: identity.error || 'Не удалось определить пользователя.'
      };

      if (identity.notRegistered) authResponse.notRegistered = true;
      if (identity.blocked) authResponse.blocked = true;

      return withStatus(authResponse, identity.status || 401);
    }

    try {
      logFirstEntryIfNeeded_(
        new Date().toISOString().slice(0, 10),
        user
      );
    } catch (e) {
      console.error('Не удалось записать вход: ' + e.message);
    }
  } else {
    // Все остальные маршруты требуют активного пользователя.
    if (!identity.ok) {
      var denied = {
        ok: false,
        error: identity.error || 'Требуется вход в систему.'
      };

      if (identity.notRegistered) denied.notRegistered = true;
      if (identity.blocked) denied.blocked = true;

      return withStatus(denied, identity.status || 401);
    }

    // ALL означает любую роль, но только после успешной идентификации.
    if (matchedRoute.roles !== 'ALL' &&
        matchedRoute.roles.indexOf(user.role) === -1) {
      logAudit_(user, 'Доступ отклонён', 'Функционал', path,
        'Роль «' + user.role + '» не имеет полномочий.');

      return withStatus({
        ok: false,
        error: 'Недостаточно полномочий.'
      }, 403);
    }
  }

  try {
    var data = matchedRoute.handler(user, {
      path: pathParams,
      query: query,
      body: body
    });

    // Обработчик мог сам выставить статус (например, 201 — «создано»).
    if (data && typeof data === 'object' && !Array.isArray(data) &&
        data.__status !== undefined) {
      return wrap(data);
    }

    return withStatus(data, 200);

  } catch (e) {
    var status = Number(e.status) || 500;

    if (status >= 500) {
      console.error('apiCall: ' + e.message);
    }

    var errorResponse = {
      ok: false,
      error: status >= 500
        ? 'Внутренняя ошибка сервера.'
        : e.message
    };

    if (e.extra) {
      Object.keys(e.extra).forEach(function (key) {
        errorResponse[key] = e.extra[key];
      });
    }

    return withStatus(errorResponse, status);
  }
}

/** Удаляет внутренние служебные поля из ответа. */
function wrap(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return data;
  }

  Object.keys(data).forEach(function (key) {
    var value = data[key];

    if (value && typeof value === 'object' &&
        !Array.isArray(value) &&
        (value.__row || value.sheetName)) {
      delete data[key];
    }
  });

  return data;
}

/** Добавляет HTTP-подобный статус для клиентского shim. */
function withStatus(data, status) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    data = { ok: true, result: data };
  }

  data.__status = Number(status) || 200;
  return wrap(data);
}















  
