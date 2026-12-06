/**
 * Stage S5: Provider Key Health, Cooldown & Rate-Limit Store.
 * Ships with an in-memory default (`createMemoryHealthStore`), while keeping a
 * clean async/sync interface so distributed KV/Redis adapters can plug in later.
 */

export function createMemoryHealthStore(nowFn = () => Date.now()) {
  const keyHealth = new Map(); // slotId -> { cooldownUntil, consecutiveFailures, lastStatus, totalOk, totalFail }
  const ipBuckets = new Map(); // ip -> { windowStart, count }
  let dailyBucket = { day: dayKey(nowFn()), count: 0 };

  function dayKey(ts) {
    return new Date(ts).toISOString().slice(0, 10);
  }

  function getSlot(slotId) {
    if (!keyHealth.has(slotId)) {
      keyHealth.set(slotId, {
        cooldownUntil: 0,
        consecutiveFailures: 0,
        lastStatus: null,
        totalOk: 0,
        totalFail: 0,
      });
    }
    return keyHealth.get(slotId);
  }

  return {
    isAvailable(slotId) {
      const slot = keyHealth.get(slotId);
      if (!slot) return true;
      return nowFn() >= slot.cooldownUntil;
    },

    markSuccess(slotId) {
      const slot = getSlot(slotId);
      slot.cooldownUntil = 0;
      slot.consecutiveFailures = 0;
      slot.lastStatus = 200;
      slot.totalOk += 1;
    },

    markFailure(slotId, { status = 0, cooldownMs = 0 } = {}) {
      const slot = getSlot(slotId);
      slot.consecutiveFailures += 1;
      slot.lastStatus = status;
      slot.totalFail += 1;

      let effectiveCooldown = Number(cooldownMs) || 0;
      if (!effectiveCooldown) {
        if (status === 401 || status === 403 || status === 404) effectiveCooldown = 10 * 60_000;
        else if (status === 429) effectiveCooldown = 60_000;
        else if (status >= 500) effectiveCooldown = 15_000;
      }
      if (effectiveCooldown > 0) {
        slot.cooldownUntil = Math.max(slot.cooldownUntil, nowFn() + effectiveCooldown);
      }
    },

    checkIpRateLimit(ip, limitPerHour = 40) {
      if (!limitPerHour || limitPerHour <= 0) return { allowed: true, remaining: Infinity };
      const now = nowFn();
      const key = String(ip || 'unknown');
      const existing = ipBuckets.get(key);
      if (!existing || now - existing.windowStart >= 3_600_000) {
        ipBuckets.set(key, { windowStart: now, count: 1 });
        return { allowed: true, remaining: limitPerHour - 1 };
      }
      if (existing.count >= limitPerHour) {
        return { allowed: false, remaining: 0, retryAfterMs: 3_600_000 - (now - existing.windowStart) };
      }
      existing.count += 1;
      return { allowed: true, remaining: limitPerHour - existing.count };
    },

    checkDailyLimit(dailyLimit = 2000) {
      if (!dailyLimit || dailyLimit <= 0) return { allowed: true, remaining: Infinity };
      const today = dayKey(nowFn());
      if (dailyBucket.day !== today) dailyBucket = { day: today, count: 0 };
      if (dailyBucket.count >= dailyLimit) return { allowed: false, remaining: 0 };
      dailyBucket.count += 1;
      return { allowed: true, remaining: dailyLimit - dailyBucket.count };
    },

    snapshot() {
      const slots = {};
      for (const [k, v] of keyHealth.entries()) {
        slots[k] = {
          coolingDown: nowFn() < v.cooldownUntil,
          consecutiveFailures: v.consecutiveFailures,
          lastStatus: v.lastStatus,
          totalOk: v.totalOk,
          totalFail: v.totalFail,
        };
      }
      return { day: dailyBucket.day, dailyCount: dailyBucket.count, slots };
    },
  };
}
