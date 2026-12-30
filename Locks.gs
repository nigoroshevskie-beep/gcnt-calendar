/**
 * ГЦНТ (GAS) — Locks.gs (ТЗ этапа 5.8 §6).
 * Критическая секция записи целиком: чтение → проверки → запись.
 * LockService.getScriptLock() — глобальный, сериализует writers.
 * Это НЕ замена транзакциям: операции с несколькими листами дополнены
 * компенсацией (см. tryRollbackParticipans_ в EventsUsersEtc.gs).
 */

function withLock_(timeoutMs, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(timeoutMs || 30000)) {
    var e = new Error('Сейчас другое сохранение завершается. Повторите через несколько секунд.');
    e.status = 429;
    e.retryAfterSec = 3;
    throw e;
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
