// @bun
// src/backend.ts
var LOG = "[ikarus_char_manager]";
var SETTINGS_FILE = "settings.json";
var PREFS_FILE = "prefs.json";
var settings = {};
var prefs = {};
var lastUserId = null;
function send(payload, userId) {
  const target = userId ?? lastUserId;
  if (!target)
    return;
  spindle.sendToFrontend(payload, target);
}
async function load() {
  const [storedSettings, storedPrefs] = await Promise.all([
    spindle.storage.getJson(SETTINGS_FILE, { fallback: {} }),
    spindle.storage.getJson(PREFS_FILE, { fallback: {} })
  ]);
  settings = storedSettings && typeof storedSettings === "object" ? storedSettings : {};
  prefs = storedPrefs && typeof storedPrefs === "object" ? storedPrefs : {};
}
spindle.onFrontendMessage(async (raw, userId) => {
  const payload = raw;
  const type = String(payload?.type ?? "");
  if (userId)
    lastUserId = userId;
  if (!userId)
    return;
  if (type === "hello") {
    send({ type: "state", settings, prefs }, userId);
    return;
  }
  if (type === "save_settings") {
    const patch = payload.patch;
    if (patch && typeof patch === "object") {
      settings = { ...settings, ...patch };
      await spindle.storage.setJson(SETTINGS_FILE, settings, { indent: 2 });
    }
    send({ type: "state_saved", ok: true }, userId);
    return;
  }
  if (type === "save_prefs") {
    const patch = payload.patch;
    if (patch && typeof patch === "object") {
      prefs = { ...prefs, ...patch };
      await spindle.storage.setJson(PREFS_FILE, prefs, { indent: 2 });
    }
    send({ type: "state_saved", ok: true }, userId);
    return;
  }
});
await load();
spindle.log.info(`${LOG} ready (${Object.keys(settings).length} setting(s), ${Object.keys(prefs).length} pref(s))`);
export {
  prefs,
  settings
};
