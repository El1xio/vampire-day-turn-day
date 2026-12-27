import { MODULE_ID, patchCalendarClass } from './day-turn.mjs';

const CALENDARIA_APPS = [
  'calendaria-hud',
  'calendaria-mini-cal',
  'calendaria-big-cal',
  'calendaria-chronicle',
  'calendaria-timekeeper',
  'calendaria-sun-dial'
];

let widgetRegistered = false;

function getConfig() {
  try {
    return {
      enabled: Boolean(game.settings.get(MODULE_ID, 'enabled')),
      turnHour: Number(game.settings.get(MODULE_ID, 'turnHour'))
    };
  } catch {
    return { enabled: true, turnHour: 12 };
  }
}

function formatHour(hour) {
  return String(Math.max(0, Math.min(23, Math.floor(Number(hour) || 0)))).padStart(2, '0');
}

function ensurePatched() {
  let patched = false;
  if (CONFIG.time?.worldCalendarClass) {
    patched = patchCalendarClass(CONFIG.time.worldCalendarClass, getConfig) || patched;
  }
  const activeCal = game.time?.calendar;
  if (activeCal?.constructor) {
    patched = patchCalendarClass(activeCal.constructor, getConfig) || patched;
  }
  return patched;
}

function refreshCalendaria() {
  ensurePatched();
  try {
    game.time?.initializeCalendar?.();
  } catch (err) {
    console.warn(`${MODULE_ID} | Failed to re-initialize game.time calendar:`, err);
  }
  try {
    globalThis.CALENDARIA?.api?.refreshWidgets?.();
  } catch (err) {
    console.warn(`${MODULE_ID} | Failed to refresh Calendaria widgets:`, err);
  }
  for (const appId of CALENDARIA_APPS) {
    foundry.applications.instances.get(appId)?.render();
  }
}

function registerHudWidget() {
  if (widgetRegistered) return;
  const api = globalThis.CALENDARIA?.api;
  if (!api?.registerWidget || !api?.widgetPoints?.HUD_INDICATORS) return;

  widgetRegistered = api.registerWidget(MODULE_ID, {
    id: 'day-turn-indicator',
    insertAt: api.widgetPoints.HUD_INDICATORS,
    type: 'indicator',
    icon: () => {
      if (!game.settings.get(MODULE_ID, 'showHudIndicator')) return '';
      return getConfig().enabled ? 'fa-solid fa-moon' : 'fa-regular fa-clock';
    },
    label: () => {
      if (!game.settings.get(MODULE_ID, 'showHudIndicator')) return '';
      const cfg = getConfig();
      return cfg.enabled
        ? game.i18n.format('VDTD.HUD.ActiveLabel', { hour: formatHour(cfg.turnHour) })
        : game.i18n.localize('VDTD.HUD.InactiveLabel');
    },
    color: () => {
      if (!game.settings.get(MODULE_ID, 'showHudIndicator')) return '';
      return getConfig().enabled ? '#c92a42' : '#7a7582';
    },
    tooltip: () => {
      if (!game.settings.get(MODULE_ID, 'showHudIndicator')) return '';
      const cfg = getConfig();
      const hour = formatHour(cfg.turnHour);
      if (game.user?.isGM) {
        return game.i18n.format(
          cfg.enabled ? 'VDTD.HUD.TooltipActiveGM' : 'VDTD.HUD.TooltipInactiveGM',
          { hour }
        );
      }
      return game.i18n.format(
        cfg.enabled ? 'VDTD.HUD.TooltipActivePlayer' : 'VDTD.HUD.TooltipInactivePlayer',
        { hour }
      );
    },
    onClick: async () => {
      if (!game.user?.isGM) return;
      const next = !getConfig().enabled;
      await game.settings.set(MODULE_ID, 'enabled', next);
      const hour = formatHour(getConfig().turnHour);
      ui.notifications.info(
        game.i18n.format(next ? 'VDTD.Notifications.Enabled' : 'VDTD.Notifications.Disabled', { hour })
      );
    },
    onAttach: (el) => {
      const visible = Boolean(game.settings.get(MODULE_ID, 'showHudIndicator'));
      const active = getConfig().enabled;
      el.classList.toggle('vdtd-hidden', !visible);
      el.classList.toggle('vdtd-active', active);
      el.classList.toggle('vdtd-inactive', !active);
      el.classList.toggle('vdtd-readonly', !game.user?.isGM);
    }
  });
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'enabled', {
    name: 'VDTD.Settings.Enabled.Name',
    hint: 'VDTD.Settings.Enabled.Hint',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => refreshCalendaria()
  });

  game.settings.register(MODULE_ID, 'turnHour', {
    name: 'VDTD.Settings.TurnHour.Name',
    hint: 'VDTD.Settings.TurnHour.Hint',
    scope: 'world',
    config: true,
    type: Number,
    range: { min: 0, max: 23, step: 1 },
    default: 12,
    onChange: () => refreshCalendaria()
  });

  game.settings.register(MODULE_ID, 'showHudIndicator', {
    name: 'VDTD.Settings.ShowHudIndicator.Name',
    hint: 'VDTD.Settings.ShowHudIndicator.Hint',
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => refreshCalendaria()
  });
});

Hooks.once('setup', () => {
  ensurePatched();
  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      isEnabled: () => getConfig().enabled,
      getTurnHour: () => getConfig().turnHour,
      setEnabled: async (value) => game.settings.set(MODULE_ID, 'enabled', Boolean(value)),
      setTurnHour: async (hour) => game.settings.set(MODULE_ID, 'turnHour', Math.max(0, Math.min(23, Math.floor(Number(hour) || 0)))),
      toggle: async () => game.settings.set(MODULE_ID, 'enabled', !getConfig().enabled),
      refresh: () => refreshCalendaria()
    };
  }
});

Hooks.once('calendaria.ready', () => {
  ensurePatched();
  registerHudWidget();
  refreshCalendaria();
});

Hooks.once('ready', () => {
  if (!game.modules.get('calendaria')?.active) {
    ui.notifications.error(game.i18n.localize('VDTD.Notifications.MissingCalendaria'));
    return;
  }
  ensurePatched();
  registerHudWidget();
});

for (const hook of ['calendaria.calendarSwitched', 'calendaria.remoteCalendarSwitch', 'calendaria.calendarUpdated']) {
  Hooks.on(hook, () => {
    ensurePatched();
    globalThis.CALENDARIA?.api?.refreshWidgets?.();
  });
}
