/**
 * ГЦНТ (GAS) — MigrateFromNode.gs (этап 5.8.6, пока не выполняется).
 *
 * Перенос данных из PostgreSQL → Google Sheets по фактическому дампу
 * (формат из app/scripts/verify-backup.mjs: {tables:{name:{columns,rows}}}).
 * Запуск ТОЛЬКО после отдельного разрешения владельца. Идемпотентно:
 * существующие ID пропускаются; отчёт сверки формируется в AuditLog и лог.
 */

var MIGRATION_TABLE_MAP = [
  { sheet: 'Divisions',         table: 'divisions' },
  { sheet: 'Users',             table: 'users' },
  { sheet: 'Employees',         table: 'employees' },
  { sheet: 'Directory',         table: 'directory_items' },
  { sheet: 'Settings',          table: 'settings' },
  { sheet: 'Events',            table: 'events' },
  { sheet: 'EventParticipants', table: 'participants' },
  { sheet: 'AuditLog',          table: 'audit_log' },
];

function runNodeMigration() {
  var json = PropertiesService.getScriptProperties().getProperty('GCNT_MIGRATION_JSON');
  if (!json) {
    throw new Error('Не задан GCNT_MIGRATION_JSON (дамп из verify-backup.mjs).');
  }
  return migrateFromNodeDump_(json);
}

function migrateFromNodeDump_(jsonText) {
  var dump = JSON.parse(jsonText).tables || {};
  var report = { migrated: {}, skipped: {}, mismatch: [] };

  MIGRATION_TABLE_MAP.forEach(function (m) {
    var payload = dump[m.table];
    if (!payload) { report.mismatch.push('таблица отсутствует в дампе: ' + m.table); return; }
    var columns = payload.columns || [];
    var idx = {};
    columns.forEach(function (c, i) { idx[c] = i; });

    var existing = {};
    storeRows_(m.sheet).forEach(function (r) { existing[String(r.ID)] = true; });

    var created = 0;
    var skipped = 0;
    var batch = [];
    payload.rows.forEach(function (row) {
      var id = String(row[idx['id']]);
      if (existing[id]) { skipped++; return; }
      var obj = { 'ID': id };
      SHEETS_DEF[m.sheet].forEach(function (h) {
        if (h === 'ID') return;
        var srcKey = Object.keys(idx).filter(function (k) {
          return k.toLowerCase() === h.toLowerCase().replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
        })[0];
        if (!srcKey) {
          var direct = pgToSheetKey_[m.table] && pgToSheetKey_[m.table][h];
          srcKey = direct;
        }
        if (srcKey === undefined) return;
        var v = row[idx[srcKey]];
        if (v !== null && typeof v === 'object' && v !== '') v = JSON.stringify(v);
        obj[h] = (v === undefined || v === null) ? '' : v;
      });
      batch.push(obj);
      created++;
    });
    storeAppendMany_(m.sheet, batch);
    report.migrated[m.sheet] = created;
    report.skipped[m.sheet] = skipped;
  });

  // Сверка количеств: БД-дамп vs Sheets.
  var mismatch = [];
  MIGRATION_TABLE_MAP.forEach(function (m) {
    var payload = dump[m.table];
    if (!payload) return;
    var actual = storeRows_(m.sheet).length;
    var expected = payload.rows.length;
    if (actual !== expected) mismatch.push(m.sheet + ': дампа ' + expected + ' / Sheets ' + actual);
  });
  report.mismatch = report.mismatch.concat(mismatch);
  logAudit_(null, 'Миграция данных из PostgreSQL', 'База', 'migration',
    'перенесено: ' + JSON.stringify(report.migrated) +
    '; пропущено (уже есть): ' + JSON.stringify(report.skipped) +
    (mismatch.length ? '; РАСХОЖДЕНИЯ: ' + mismatch.join('; ') :
      '; сверка количеств: совпадает'));
  return report;
}

/** Прямые соответствия имён колонок Postgres → Sheets (по факту). */
var pgToSheetKey_ = {
  events: { Name:'name', NameNorm:'name_norm', Type:'type', Category:'category',
    StartsAt:'starts_at', EndsAt:'ends_at', VenueText:'venue',
    ResponsibleUserId:'responsible_user_id', DivisionId:'division_id',
    Status:'status', Description:'description', Format:'format', Note:'note',
    UnplannedReason:'unplanned_reason', Version:'version', CreatedAt:'created_at',
    CreatedBy:'created_by', UpdatedAt:'updated_at', UpdatedBy:'updated_by',
    DeletedAt:'deleted_at' },
  users: { FullName:'full_name', Email:'email', DivisionId:'division_id',
    Role:'role', Status:'status', AddedAt:'added_at', LastLoginAt:'last_login_at',
    Note:'note', DeletedAt:'deleted_at' },
  employees: { FullName:'full_name', Position:'position', DivisionId:'division_id',
    Phone:'phone', Email:'email', IsActive:'is_active', UserId:'user_id',
    Note:'note', DeletedAt:'deleted_at' },
  divisions: { Name:'name', Type:'type', Head:'head', Phone:'phone',
    Email:'email', IsActive:'is_active', Note:'note', DeletedAt:'deleted_at' },
  directory_items: { Category:'category', Value:'value', SortOrder:'sort_order',
    IsActive:'is_active', Note:'note', DeletedAt:'deleted_at' },
  participants: { EventId:'event_id', UserId:'user_id', ParticipantRole:'role',
    Confirmed:'confirmed', Note:'note', CreatedAt:'created_at', DeletedAt:'deleted_at' },
  audit_log: { At:'at', ActorEmail:'actor_email', ActorRole:'actor_role',
    Event:'event', ObjectType:'object_type', ObjectId:'object_id',
    Description:'description', Details:'details' },
  settings: { Key:'key', Value:'value', Description:'description', UpdatedAt:'updated_at' },
};

/** Прямые соответствия имён колонок Postgres → Sheets (по факту). */
var pgToSheetKey_ = {
  events: { Name:'name', NameNorm:'name_norm', Type:'type', Category:'category',
    StartsAt:'starts_at', EndsAt:'ends_at', VenueText:'venue',
    ResponsibleUserId:'responsible_user_id', DivisionId:'division_id',
    Status:'status', Description:'description', Format:'format', Note:'note',
    UnplannedReason:'unplanned_reason', Version:'version', CreatedAt:'created_at',
    CreatedBy:'created_by', UpdatedAt:'updated_at', UpdatedBy:'updated_by',
    DeletedAt:'deleted_at' },
  users: { FullName:'full_name', Email:'email', DivisionId:'division_id',
    Role:'role', Status:'status', AddedAt:'added_at', LastLoginAt:'last_login_at',
    Note:'note', DeletedAt:'deleted_at' },
  employees: { FullName:'full_name', Position:'position', DivisionId:'division_id',
    Phone:'phone', Email:'email', IsActive:'is_active', UserId:'user_id',
    Note:'note', DeletedAt:'deleted_at' },
  divisions: { Name:'name', Type:'type', Head:'head', Phone:'phone',
    Email:'email', IsActive:'is_active', Note:'note', DeletedAt:'deleted_at' },
  directory_items: { Category:'category', Value:'value', SortOrder:'sort_order',
    IsActive:'is_active', Note:'note', DeletedAt:'deleted_at' },
  participants: { EventId:'event_id', UserId:'user_id', ParticipantRole:'role',
    Confirmed:'confirmed', Note:'note', CreatedAt:'created_at', DeletedAt:'deleted_at' },
  audit_log: { At:'at', ActorEmail:'actor_email', ActorRole:'actor_role',
    Event:'event', ObjectType:'object_type', ObjectId:'object_id',
    Description:'description', Details:'details' },
  settings: { Key:'key', Value:'value', Description:'description', UpdatedAt:'updated_at' },
};