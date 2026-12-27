export const MODULE_ID = 'vampire-day-turn-day';

const PATCHED_SYMBOL = Symbol.for(`${MODULE_ID}.patched`);

/**
 * Compute calendar time-unit sizes and the day-turn offset in seconds.
 *
 * @param {object} calendar - Calendaria / Foundry CalendarData instance.
 * @param {number} turnHour - Hour of the day at which the calendar date rolls over (e.g. 12 for noon).
 * @returns {{ secPerMin: number, secPerHour: number, secPerDay: number, hoursPerDay: number, turnSec: number }}
 */
export function computeTurnSeconds(calendar, turnHour) {
  const secPerMin = calendar?.days?.secondsPerMinute ?? 60;
  const minPerHour = calendar?.days?.minutesPerHour ?? 60;
  const hoursPerDay = calendar?.days?.hoursPerDay ?? 24;
  const secPerHour = secPerMin * minPerHour;
  const secPerDay = secPerHour * hoursPerDay;
  const numericHour = Number(turnHour);
  const clampedHour = Number.isFinite(numericHour)
    ? Math.max(0, Math.min(hoursPerDay - 1, Math.floor(numericHour)))
    : 0;
  return {
    secPerMin,
    secPerHour,
    secPerDay,
    hoursPerDay,
    turnSec: clampedHour * secPerHour
  };
}

/**
 * Shift `timeToComponents` so the calendar date (year, month, day, weekday, season)
 * turns over at `turnHour` (e.g. 12:00) while keeping physical clock time (hour, minute, second)
 * unchanged (00:00..23:59).
 *
 * @param {Function} origFn - Original `CalendarData.prototype.timeToComponents`.
 * @param {object} calendar - Calendar instance (`this`).
 * @param {number} worldTime - World time in seconds.
 * @param {number} turnHour - Rollover hour (0..hoursPerDay-1).
 * @returns {object} Calendar time components.
 */
export function shiftTimeToComponents(origFn, calendar, worldTime, turnHour) {
  if (typeof worldTime !== 'number' || !Number.isFinite(worldTime)) {
    return origFn.call(calendar, worldTime);
  }
  const { turnSec } = computeTurnSeconds(calendar, turnHour);
  if (turnSec === 0) return origFn.call(calendar, worldTime);

  const dateComp = origFn.call(calendar, worldTime - turnSec);
  const clockComp = origFn.call(calendar, worldTime);
  return {
    ...dateComp,
    hour: clockComp.hour,
    minute: clockComp.minute,
    second: clockComp.second
  };
}

/**
 * Exact inverse of `shiftTimeToComponents`.
 *
 * For a given calendar date D:
 * - Hours in [turnHour, hoursPerDay) (e.g. 12:00..23:59) occur in the first half of Day D.
 * - Hours in [0, turnHour) (e.g. 00:00..11:59) occur after midnight, in the second half of Day D.
 *
 * @param {Function} origFn - Original `CalendarData.prototype.componentsToTime`.
 * @param {object} calendar - Calendar instance (`this`).
 * @param {object} components - Calendar time components.
 * @param {number} turnHour - Rollover hour (0..hoursPerDay-1).
 * @returns {number} World time in seconds.
 */
export function shiftComponentsToTime(origFn, calendar, components, turnHour) {
  if (!components || typeof components !== 'object') {
    return origFn.call(calendar, components);
  }
  const { secPerMin, secPerHour, secPerDay, turnSec } = computeTurnSeconds(calendar, turnHour);
  if (turnSec === 0) return origFn.call(calendar, components);

  const baseTime = origFn.call(calendar, components);
  const hour = components.hour ?? 0;
  const minute = components.minute ?? 0;
  const second = components.second ?? 0;
  const timeOfDaySec = hour * secPerHour + minute * secPerMin + second;

  return timeOfDaySec < turnSec ? baseTime + secPerDay : baseTime;
}

/**
 * Shift `CalendarData.prototype.add` so adding time-of-day deltas (e.g. `{ hour: 1 }` at 11:00)
 * and date deltas (e.g. `{ day: 1 }` at 02:00) both respect the day-turn boundary cleanly.
 *
 * @param {Function} origFn - Original `CalendarData.prototype.add`.
 * @param {object} calendar - Calendar instance (`this`).
 * @param {number|object} startTime - World time in seconds or components object.
 * @param {number|object} delta - Seconds or component delta object.
 * @param {number} turnHour - Rollover hour (0..hoursPerDay-1).
 * @returns {number|object} Resulting world time (or components if startTime was an object).
 */
export function shiftAdd(origFn, calendar, startTime, delta, turnHour) {
  const { secPerMin, secPerHour, turnSec } = computeTurnSeconds(calendar, turnHour);
  if (turnSec === 0) return origFn.call(calendar, startTime, delta);

  const isComponentsInput = typeof startTime === 'object' && startTime !== null;
  const startSec = isComponentsInput ? calendar.componentsToTime(startTime) : startTime;

  let resultSec;
  if (typeof delta === 'number') {
    resultSec = startSec + delta;
  } else if (delta && typeof delta === 'object') {
    const timeDeltaSec =
      (delta.hour ?? 0) * secPerHour +
      (delta.minute ?? 0) * secPerMin +
      (delta.second ?? 0);

    const dateDelta = {};
    let hasDateDelta = false;
    for (const key of ['year', 'month', 'day', 'dayOfMonth']) {
      if (delta[key]) {
        dateDelta[key] = delta[key];
        hasDateDelta = true;
      }
    }

    if (hasDateDelta) {
      const shiftedBase = origFn.call(calendar, startSec - turnSec, dateDelta);
      resultSec = shiftedBase + turnSec + timeDeltaSec;
    } else {
      resultSec = startSec + timeDeltaSec;
    }
  } else {
    return origFn.call(calendar, startTime, delta);
  }

  return isComponentsInput ? calendar.timeToComponents(resultSec) : resultSec;
}

/**
 * Idempotently patch a CalendarData class (Calendaria's worldCalendarClass)
 * so its day rollover uses the configured turn hour when enabled.
 *
 * @param {Function|null|undefined} CalendarClass - Calendar constructor.
 * @param {() => { enabled: boolean, turnHour: number }} getConfig - Dynamic config reader.
 * @returns {boolean} True if patched or already patched.
 */
export function patchCalendarClass(CalendarClass, getConfig) {
  const proto = CalendarClass?.prototype;
  if (!proto) return false;
  if (proto[PATCHED_SYMBOL]) return true;

  const origTimeToComponents = proto.timeToComponents;
  const origComponentsToTime = proto.componentsToTime;
  const origAdd = proto.add;

  if (typeof origTimeToComponents !== 'function' || typeof origComponentsToTime !== 'function') {
    return false;
  }

  proto.timeToComponents = function timeToComponents(time = 0) {
    const cfg = getConfig();
    if (!cfg?.enabled) return origTimeToComponents.call(this, time);
    return shiftTimeToComponents(origTimeToComponents, this, time, cfg.turnHour);
  };

  proto.componentsToTime = function componentsToTime(components = {}) {
    const cfg = getConfig();
    if (!cfg?.enabled) return origComponentsToTime.call(this, components);
    return shiftComponentsToTime(origComponentsToTime, this, components, cfg.turnHour);
  };

  if (typeof origAdd === 'function') {
    proto.add = function add(startTime, delta) {
      const cfg = getConfig();
      if (!cfg?.enabled) return origAdd.call(this, startTime, delta);
      return shiftAdd(origAdd, this, startTime, delta, cfg.turnHour);
    };
  }

  proto[PATCHED_SYMBOL] = true;
  return true;
}
