// Local review deliberately ignores .env and forces saved-only data even if
// live settings exist in the user's shell.
process.env.CHAINFRAME_LIVE_DATA='false';
process.env.RADAR_AUTOSCAN='false';
process.env.PORT='4322';
await import('../server/index.mjs');
