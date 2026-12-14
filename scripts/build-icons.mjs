import { getIconById } from "runeicons";
import { writeFileSync } from "node:fs";

const ids = {
  arrowRight: "arrows-arrow-right", arrowUpRight: "arrows-arrow-up-right", chevronDown: "arrows-chevron-down",
  refresh: "arrows-rotate-cw", copy: "code-copy", check: "indicators-check", x: "indicators-x", plus: "indicators-plus",
  info: "indicators-info", alert: "indicators-triangle-alert", circleCheck: "indicators-circle-check", circleX: "indicators-circle-x",
  send: "messaging-send", chat: "messaging-message-circle", mail: "messaging-mail", phone: "messaging-phone",
  chart: "metrics-chart-bar", trending: "metrics-trending-up", activity: "metrics-activity", rupee: "money-indian-rupee",
  wallet: "money-wallet", receipt: "money-receipt", tag: "money-tag", calendar: "schedule-calendar", clock: "schedule-clock",
  alarm: "schedule-alarm-clock", shield: "identity-shield-check", users: "identity-users", userPlus: "identity-user-plus",
  lock: "identity-lock", settings: "tools-settings", search: "tools-search", flag: "tools-flag", home: "tools-house",
  filter: "tools-list-filter", eye: "senses-eye", hand: "senses-hand", grid: "layouts-layout-grid", file: "documents-file-text",
  list: "documents-clipboard-list", zap: "other-zap", play: "playback-play", trash: "tools-trash", terminal: "code-terminal",
  globe: "other-globe", bulb: "other-zap",
};
const out = {};
for (const [k, id] of Object.entries(ids)) {
  const v = getIconById(id)?.variants.normal;
  if (!v) throw new Error(`missing icon ${id}`);
  out[k] = { viewBox: v.viewBox, markup: v.markup.replace(/\r?\n/g, "") };
}
writeFileSync("components/icons.generated.ts",
  `export const ICONS = ${JSON.stringify(out, null, 0)} as const;\nexport type IconName = keyof typeof ICONS;\n`);
console.log(Object.keys(out).length, "icons");
