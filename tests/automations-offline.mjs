// node tests/automations-offline.mjs     Picks the right automation to change, and only that one.
import { readFileSync } from "node:fs"
const src = readFileSync(new URL("../electron/core/notionWindow.mjs", import.meta.url), "utf8"), find = src.match(/export function findAutomation[\s\S]*?\n}\n/)[0].replace("export ", "")
const f = new Function(find + "return findAutomation")(), list = [{ name: "NPC", about: "When Collected set to checked, x" }, { name: "NPC", about: "When Usage > 1, x" }, { name: "+2", about: "Recurring process When Status set to Complete and Stop set to unchecked, x" }]
const ok = (n, c) => { console.log(c ? "ok " : "BAD", n); if (!c) process.exitCode = 1 }
ok("same name, picked by trigger", f(list, { name: "NPC", triggers: ["Usage > 1"] }) === 1)
ok("older name", f(list, { name: "+3", replaces: "+2", triggers: ["Status set to Complete", "Stop set to unchecked"] }) === 2)
ok("not there, so it's new", f(list, { name: "Other", triggers: ["Page added"] }) === -1)
let m = ""; try { f(list, { name: "NPC", triggers: ["Page added"] }) } catch (e) { m = e.message } ok("unsure, so nothing is touched", /more than one/.test(m))
