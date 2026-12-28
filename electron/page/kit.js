// Runs inside the Notion window. It only opens a database's settings, finds one formula column by its exact name,
// pastes the formula, checks it, and closes. It never presses anything in the database itself, and it stops at
// the first thing it doesn't recognise.
(() => {
  if (window.__ols) return "ready"
  const S = (ms) => new Promise((r) => setTimeout(r, ms))
  const vis = (e) => !!e && e.getClientRects().length > 0
  const txt = (e) => (e.innerText || "").replace(/\s+/g, " ").trim()
  const press = (e) => {
    const o = { bubbles: true, cancelable: true, view: window, button: 0 }
    e.dispatchEvent(new PointerEvent("pointerdown", o)); e.dispatchEvent(new MouseEvent("mousedown", o))
    e.dispatchEvent(new PointerEvent("pointerup", o)); e.dispatchEvent(new MouseEvent("mouseup", o)); e.click()
  }
  const stop = (m) => { throw new Error(m) }
  const wait = async (f, what, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { const r = f(); if (r) return r; await S(70) } stop(`Couldn't find ${what} in Notion.`) }
  const all = (sel, root = document) => [...root.querySelectorAll(sel)].filter(vis)
  const ROLES = "[role=menuitem],[role=option],[role=button]"
  const byText = (t, root) => all(ROLES, root).filter((e) => txt(e) === t)

  const dialog = () => all("[role=dialog]").filter((d) => d.querySelector("[contenteditable=true]") && /Edit formula/.test(d.innerText)).pop()
  const box = () => all("[contenteditable=true]", dialog()).pop()
  const select = () => { const b = box(); b.focus(); const r = document.createRange(); r.selectNodeContents(b); const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
  const read = async () => { select(); await S(120); const d = new DataTransfer(); box().dispatchEvent(new ClipboardEvent("copy", { clipboardData: d, bubbles: true, cancelable: true })); return d.getData("text/plain") }
  const paste = async (t) => { select(); await S(100); const d = new DataTransfer(); d.setData("text/plain", t); box().dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); await S(350) }
  // Notion ends every formula error with its position, like [13,24]. No position means no error.
  const problem = () => { const lines = dialog().innerText.split("\n").map((l) => l.trim()); return lines.find((l) => /\[\d+,\s*\d+\]$/.test(l)) || "" }
  const clean = (s) => s.replace(/\r/g, "").normalize("NFC").trim()
  // Notion shows prop("X") as just X. Used when copying back gives nothing; the app checks the exact text from outside anyway.
  const seen = (s) => s.replace(/(?:prop|var|context)\("([^"]+)"\)/g, "$1").replace(/[\s\u200b\ufeff]+/g, "")
  const landed = async (formula) => { const back = clean(await read()); return { back, ok: back === clean(formula) || (!back && seen(box().innerText) === seen(formula)) } }
  // In long formulas Notion sometimes leaves a property as plain text: prop("Milestones"). Taking out just that piece and
  // putting it back makes it link, the way you'd fix it by hand.
  const loose = () => {
    const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT), at = []; let text = "", n
    while ((n = walk.nextNode())) {
      const token = n.parentElement.closest('[contenteditable="false"]')
      for (let i = 0; i < n.data.length; i++) { at.push([n, i]); text += token ? "\u0000" : n.data[i] }
    }
    return [...text.matchAll(/(?:prop|var|context)\("[^"\u0000]+"\)/g)].map((m) => ({ piece: m[0], from: at[m.index], to: at[m.index + m[0].length - 1] }))
  }
  const relink = async () => {
    let skip = 0
    for (let i = 0; i < 160; i++) {
      const left = loose(); if (skip >= left.length) return left.length
      if (!problem()) return 0
      const mark = (x) => { const r = document.createRange(); box().focus(); r.setStart(x.from[0], x.from[1]); r.setEnd(x.to[0], x.to[1] + 1); const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
      const x = left[skip]
      mark(x); await S(90)
      const d = new DataTransfer(); d.setData("text/plain", x.piece)
      box().dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); await S(220)
      if (loose().length < left.length) continue
      // After some emoji Notion loses count and never links pasted text. Picking the name from its list always works.
      const again = loose()[skip]; if (!again || again.piece !== x.piece) { skip++; continue }
      const name = x.piece.match(/"(.+)"/)[1].trim(), option = () => all("[role=menuitem],[role=option]", dialog()).find((e) => txt(e) === name.replace(/\s+/g, " "))
      mark(again); await S(90); document.execCommand("insertText", false, name.split(/\s/)[0])
      let o = null; for (let k = 0; k < 25 && !o; k++) { await S(100); o = option() }
      if (o) { press(o); await S(300) }
      // Half a name left behind: the caller pastes the whole formula again.
      if (loose().length >= left.length || !o) return -1
    }
    return loose().length
  }
  // A name Notion linked to the wrong database ("Token … does not match block's collection [a,b]") is found from the
  // error's position, deleted, typed again and picked from Notion's list, the way you'd fix it by hand.
  const repick = async () => {
    const m = problem().match(/(?:does not match block|is not a valid property|Cannot find property).*\[(\d+),\s*(\d+)\]$/)
    if (!m) return false
    // Notion counts a linked name as one character: walk the editor the same way to find the chip at the end of [a,b].
    const a = +m[1], b = +m[2], seq = []
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) for (const ch of c.data) seq.push(ch); else if (c.nodeType === 1 && c.getAttribute("contenteditable") === "false") seq.push(c); else if (c.nodeName === "BR") seq.push("\n"); else { walk(c); if (/^(DIV|P)$/.test(c.nodeName) && c.nextSibling) seq.push("\n") } } }
    walk(box())
    const chip = seq.slice(a, b + 3).find((x) => typeof x !== "string")
    if (window.__olsDebug) window.__olsRepick = (window.__olsRepick || "") + " [" + seq.slice(a, b + 3).map((x) => typeof x === "string" ? x : "<" + x.textContent + ">").join("") + "]"
    if (!chip) return false
    const name = chip.textContent.trim()
    const r = document.createRange(); box().focus(); r.selectNode(chip); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); await S(90)
    document.execCommand("insertText", false, name.split(/\s/)[0])
    const option = () => all("[role=menuitem],[role=option]", dialog()).find((e) => txt(e) === name.replace(/\s+/g, " "))
    let o = null; for (let k = 0; k < 25 && !o; k++) { await S(100); o = option() }
    if (!o) return false
    press(o); await S(400)
    return true
  }
  const closeDialog = async () => {
    const d = dialog(); if (!d) return
    const box = d.getBoundingClientRect()
    // The close button is the one in the top right corner.
    const x = all("[role=button]", d).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.top < box.top + 60 && r.right > box.right - 60 && r.width < 50).sort((a, b) => b[1].right - a[1].right)[0]
    if (!x) stop("Couldn't find how to close the formula editor.")
    press(x[0]); await wait(() => !dialog(), "the closed editor"); await S(250)
  }

  const search = () => all("input").find((i) => /Search for a property/i.test(i.placeholder))
  const openList = async () => {
    if (search()) return
    for (let t = 0; t < 3 && !byText("Edit properties").length; t++) {
      press((await wait(() => all("[role=button][aria-label=Settings]").length && all("[role=button][aria-label=Settings]"), "the database settings", 20000)).pop())
      for (let k = 0; k < 25 && !byText("Edit properties").length; k++) await S(100)
    }
    press(await wait(() => byText("Edit properties").pop(), '"Edit properties"', 2000))
    await wait(search, "the property list"); await S(250)
  }
  const goBack = async () => {
    // "Edit property" has a back arrow before its title.
    const title = all("*").filter((e) => e.children.length === 0 && txt(e) === "Edit property").pop(); if (!title) return
    let p = title; for (let i = 0; i < 6 && p; i++) { const b = all("[role=button]", p).find((e) => !txt(e) && e.getBoundingClientRect().right <= title.getBoundingClientRect().left + 4); if (b) { press(b); await S(500); return } p = p.parentElement }
  }
  const type = async (input, v) => { input.focus(); input.select(); document.execCommand("insertText", false, v); await S(350) }

  // ---------------- buttons ----------------
  // The button editor lists its steps; each one has fields, and each field holds a formula.
  const overlays = () => [...document.querySelectorAll(".notion-overlay-container")]
  const label = (e) => e.getAttribute("aria-label") || ""
  const editor = () => all("[role=dialog]").filter((d) => (all("[role=button]", d).some((b) => txt(b) === "Save") || (all("[role=button]", d).some((b) => txt(b) === "Cancel") && /triggers? occurs?|New trigger|Add trigger/.test(d.innerText))) && d.querySelector("input") && /Do\b/.test(d.innerText) && !/Edit formula/.test(d.innerText)).pop()
  const inEd = (f, what) => wait(() => { const d = editor(); return d && f(all("[role=button]", d)) }, what)
  // Only Notion's open menus, never the page or the editor behind them.
  const choices = () => overlays().flatMap((o) => all("[role=menuitem],[role=option]", o)).filter((e) => !(editor() && editor().contains(e)))
  const choose = async (t) => { const e = await wait(() => choices().filter((e) => (typeof t === "string" ? txt(e) === t : t.test(txt(e)))).pop(), `${t} in the menu`); press(e); await S(400) }
  // A column list is long and only partly drawn, so the name goes in its search box first.
  const chooseColumn = async (name) => {
    const n = name.trim().replace(/\s+/g, " ")
    const input = await wait(() => overlays().flatMap((o) => all("input", o)).filter((i) => /search/i.test(i.placeholder) && !(editor() && editor().contains(i))).pop(), "the column search", 4000).catch(() => null)
    if (input) await type(input, n)
    await choose(n)
  }
  const show = async (e) => { e.scrollIntoView({ block: "center" }); await S(250); return e }
  const noConvert = () => {
    const c = overlays().flatMap((o) => all("[role=button]", o)).find((e) => txt(e) === "Convert")
    if (c) { const no = overlays().flatMap((o) => all("[role=button]", o)).filter((e) => txt(e) === "Cancel").pop(); if (no) press(no); stop("Notion asked to turn a formula into text, so it was cancelled.") }
  }
  const steps = () => {
    // Every step has a "More" menu. (The drag handle is missing when there's only one step.)
    // In automations the triggers come first, so only what's below "Do" counts.
    const ed = editor(), one = (c) => all("[role=button]", c).filter((e) => label(e) === "More").length
    const top = (c) => all("[role=button]", c).some((e) => /^(Add action|New action|Save|Cancel)$/.test(txt(e)))
    const start = all("*", ed).filter((e) => e.children.length === 0 && txt(e) === "Do").pop()
    return all("[role=button]", ed).filter((e) => label(e) === "More" && (!start || start.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)).map((h) => { let c = h; while (c.parentElement && c.parentElement !== ed && one(c.parentElement) === 1 && !top(c.parentElement)) c = c.parentElement; return c })
  }
  const EXTRA = /^(Define variables|Define another variable…|Edit (a )?property|Add action|New action|Save|Cancel|Done|Enable)$/
  const fieldsOf = (c) => {
    const named = all("[role=button]", c).filter((e) => txt(e)), title = txt(named[0]), rest = named.slice(1).filter((e) => !EXTRA.test(txt(e)))
    // "Add page to X as Y": Y is X's default template, which Notion fills in by itself.
    const add = title.match(/^Add page to (.+?)(?: as (.+))?$/), on = add ? txt(rest[0] ?? c) : /^Edit /.test(title) ? title.replace(/^Edit /, "") : null
    if (add) { rest.shift(); if (add[2] && rest[0] && title.endsWith(` as ${txt(rest[0])}`)) rest.shift() } else if (on && rest[0] && txt(rest[0]) === on) rest.shift()
    const out = [], used = new Set()
    for (const n of rest) {
      if (used.has(n)) continue
      const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); w.currentNode = n
      let t; while ((t = w.nextNode())) { if (!n.contains(t) && t.data.trim()) break }
      let value = t && t.parentElement; const b = value && value.closest("[role=button]")
      if (b && EXTRA.test(txt(b))) value = null
      if (b && c.contains(b)) used.add(b)
      out.push({ name: txt(n), value })
    }
    return { title, on, fields: out }
  }
  // Writes the formula in the open editor and closes it with Save.
  const fill = async (src) => {
    await wait(dialog, "the formula editor"); await S(450)
    let got = { ok: false }
    for (let i = 0; i < 5 && !got.ok; i++) { await paste(src); got = await landed(src); if (!got.ok) await S(500) }
    if (!got.ok) stop("A button formula came out different, so the button wasn't saved.")
    let bad = problem()
    for (let i = 0; i < 4 && bad; i++) { for (let k = 0; k < 6 && bad; k++) { await S(250); bad = problem() } if (bad && loose().length) { const left = await relink(); await S(400); bad = problem(); if (bad && left) { await paste(src); await S(400); bad = problem() } } }
    for (let i = 0; i < 20 && bad && (await repick()); i++) { for (let k = 0; k < 8 && problem() === bad; k++) await S(250); bad = problem(); if (bad && loose().length) { await relink(); bad = problem() } }
    if (bad) stop(`Notion says: ${bad}`)
    press(all("[role=button]", dialog()).find((e) => /^(Save|Done)$/.test(txt(e)))); await wait(() => !dialog(), "the closed formula editor"); await S(500)
  }
  const icon = (name) => inEd((b) => { const i = b.findLastIndex((e) => txt(e) === name); return i < 0 ? null : b.slice(i).find((e) => label(e) === "Formulas") }, `the formula icon of "${name}"`)
  const openField = async (i, name) => {
    const f = () => fieldsOf(steps()[i]).fields.find((x) => x.name === name)
    if (!f()) stop(`Step ${i + 1} has no "${name}".`)
    if (!f().value) { press(await show(await icon(name))); return }
    await show(f().value); press(f().value); await S(350); noConvert(); await wait(dialog, `the formula of "${name}"`)
    await S(350)
  }
  const calm = async () => { const t = all("*", editor()).filter((e) => e.children.length === 0 && /^(Do|When)$/.test(txt(e))).pop(); if (t) { press(t); await S(350) } }
  // The text can take a moment to appear, so an empty answer is only believed when the box is empty too.
  const readSoon = async () => { let t = ""; for (let k = 0; k < 12; k++) { t = clean(await read()); if (t) return t; await S(200); if (k > 3 && !seen(box().innerText)) return "" } stop("Couldn't read a formula.") }
  let strict = false
  const shut = async () => { if (strict && all("[role=button]", dialog()).some((e) => /^(Save|Discard all changes)$/.test(txt(e)))) stop("Notion thinks a formula changed, so reading stopped."); press(all("[role=button]", dialog()).find((e) => /^(Save|Done)$/.test(txt(e)))); await wait(() => !dialog(), "the closed formula"); await S(250) }
  /** The text a step shows after a label, for parts that aren't properties (People, Message). */
  const after = (c, name) => { const l = all("*", c).filter((e) => e.children.length === 0 && txt(e) === name)[0]; if (!l) return null; const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); w.currentNode = l; let t; while ((t = w.nextNode())) if (!l.contains(t) && t.data.trim()) return t.parentElement; return null }
  const readSteps = async () => {
    const out = []
    for (let i = 0; i < steps().length; i++) {
      const s = fieldsOf(steps()[i]), set = []
      if (/^Send notification to/.test(s.title)) {
        const who = after(steps()[i], "People"), msg = after(steps()[i], "Message"); let message = null
        if (msg) { press(await show(msg)); for (let k = 0; k < 20 && !dialog(); k++) await S(100); if (dialog()) { await S(300); message = await readSoon(); await shut() } else await calm() }
        out.push({ notify: who ? txt(who) : null, message }); continue
      }
      const open = s.title.match(/^Open (.+) in (.+)$/); if (open) { out.push({ open: open[1], in: open[2] }); continue }
      // A fixed value instead of a formula: Set Current Page to "0".
      const fixed = s.title.match(/^Set (.+?) to (.+)$/); if (fixed) { out.push({ edit: "This page", set: [[fixed[1], { choice: fixed[2].replace(/^"\s*|\s*"$/g, "") }]] }); continue }
      if (!/^(Define variables|Add page to|Edit) ?/.test(s.title)) { out.push({ unknown: s.title }); continue }
      for (const f of s.fields) {
        if (!f.value) { set.push([f.name, null]); continue }
        const now = () => fieldsOf(steps()[i]).fields.find((x) => x.name === f.name)
        // Notion redraws a step now and then: wait for the field to be back instead of failing on it.
        for (let k = 0; k < 30 && !now()?.value; k++) await S(100)
        if (!now()?.value) { set.push([f.name, null]); continue }
        const shown = txt(now().value.closest("[role=button]") && !now().value.closest("[role=button]").contains(steps()[i]) ? now().value.closest("[role=button]") : now().value)
        press(await show(now().value)); await S(350); noConvert()
        for (let k = 0; k < 14 && !dialog(); k++) await S(90)
        if (!dialog()) { set.push([f.name, { choice: shown }]); await calm(); if (!editor()) stop("The editor closed while reading."); continue }
        await S(300); set.push([f.name, await readSoon()]); await shut()
      }
      out.push(s.title === "Define variables" ? { define: set } : s.title.startsWith("Add page to ") ? { add: s.on, set: set.filter(([, v]) => v !== null) } : { edit: s.on, set })
    }
    return out
  }
  const pick = async (name, home = null) => {
    for (let t = 0; t < 4; t++) {
      if (!choices().some((e) => txt(e) === "This page" || /^Show \d+ more/.test(txt(e)))) { press(await show(await inEd((b) => b.filter((e) => txt(e) === "Select data source").pop(), '"Select data source"'))); await S(900) }
      const box = overlays().flatMap((o) => all("input", o)).filter((x) => !editor().contains(x)).pop(); if (box && home) { await type(box, name); await S(1300) }
      const lines = (e) => e.innerText.split("\n").map((l) => l.trim()).filter(Boolean), first = choices().filter((e) => txt(e) === name || lines(e).includes(name))
      const hits = first.length > 1 && home ? first.filter((e) => lines(e).slice(1).join(" ").includes(home)) : first
      if (hits.length > 1) stop(`There's more than one "${name}" to choose from.`)
      if (hits[0]) { press(hits[0]); await S(1100); if (editor() && all("[role=button]", editor()).some((e) => txt(e) === name)) return }
      await S(400)
    }
    stop(`Couldn't choose "${name}".`)
  }
  const setChoice = async (field, choice) => {
    const c = () => all("[role=button]", editor()), at = c().findLastIndex((e) => txt(e) === field), end = c().slice(at + 1).findIndex((e) => /^Edit (a )?property$/.test(txt(e))), own = c().slice(at + 1, end < 0 ? undefined : at + 1 + end)
    const line = !own[0] || label(own[0]) === "Mentions" || label(own[0]) === "Formulas" ? all("[contenteditable=true]", steps().at(-1)).pop() : null
    if (line) { press(line); line.focus(); document.execCommand("insertText", false, choice); await S(400); return calm() }
    if (!own[0]) stop(`Couldn't open the value of "${field}".`)
    if (!choices().some((e) => txt(e) === choice)) { press(await show(own[0])); await S(700) }
    await choose(choice); await S(400); await calm()
  }
  const addField = async (name, src) => {
    press(await show(await inEd((b) => b.filter((e) => /^Edit (a )?property$/.test(txt(e))).pop(), '"Edit property"'))); await S(650)
    await chooseColumn(name); await S(700)
    if (src?.choice) return setChoice(name.trim(), src.choice)
    if (!dialog()) {
      const i = await wait(() => { const b = all("[role=button]", editor()), at = b.findLastIndex((e) => txt(e) === name.trim()); return at >= 0 && b.slice(at + 1) }, `the "${name.trim()}" field`)
      const end = i.findIndex((e) => /^Edit (a )?property$/.test(txt(e))), own = end < 0 ? i : i.slice(0, end), fx = own.find((e) => label(e) === "Formulas")
      if (fx) press(await show(fx))
      else {
        // Dates and checkboxes have a menu instead, with "Custom formula" in it.
        if (!own[0]) stop(`Couldn't open the value of "${name.trim()}".`)
        press(await show(own[0])); await S(500)
        press(await wait(() => overlays().flatMap((o) => all("*", o)).filter((e) => txt(e) === "Custom formula" && !editor().contains(e)).pop(), '"Custom formula"', 4000))
      }
    }
    await fill(src)
  }
  const addStep = async (st) => {
    press(await show(await inEd((b) => b.filter((e) => /^(New action|Add action)$/.test(txt(e))).pop(), '"Add action"'))); await S(600)
    if (st.define) {
      await choose("Define variables"); await S(1200)
      for (let i = 0; i < st.define.length; i++) {
        const [name, src] = st.define[i], fresh = (b) => b.filter((e) => /^Variable \d+$/.test(txt(e))).pop()
        if (i) { press(await show(await inEd((b) => b.filter((e) => txt(e) === "Define another variable…").pop(), '"Define another variable"'))); await S(700) }
        const tmp = txt(await inEd(fresh, "the new variable"))
        press(await show(await icon(tmp))); await fill(src)
        press(await inEd((b) => b.filter((e) => txt(e) === tmp).pop(), "the variable's name")); await S(500)
        const a = document.activeElement; if (a?.tagName !== "INPUT") stop("Couldn't name a variable.")
        await type(a, name); if (a.value !== name) stop(`A variable's name came out as "${a.value}".`)
        a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })); await S(450)
        await inEd((b) => b.find((e) => txt(e) === name), `the variable "${name}"`)
      }
    } else if (st.edit === "This page") {
      const [first, ...more] = st.set
      await choose(/^Edit property/); await S(300); await chooseColumn(first[0])
      if (first[1]?.choice !== undefined) {
        const box = () => overlays().flatMap((o) => all("input", o)).filter((x) => !editor().contains(x)).pop()
        await wait(() => choices().some((e) => txt(e) === first[1].choice) || box(), `a place for "${first[1].choice}"`); await S(300)
        if (choices().some((e) => txt(e) === first[1].choice)) await choose(first[1].choice)
        else { const i = box(); await type(i, first[1].choice); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })); await S(400) }
        await calm(); return
      }
      press(await wait(() => overlays().flatMap((o) => all("*", o)).filter((e) => txt(e) === "Custom formula" && !editor().contains(e)).pop(), '"Custom formula"')); await fill(first[1])
      for (const [n, src] of more) await addField(n, src)
    } else if (st.edit) {
      await choose(/^Edit pages in/); await S(900); await pick(st.edit, st.home); for (const [n, src] of st.set) await addField(n, src)
    } else if (st.add) {
      await choose(/^Add page to/); await S(900); await pick(st.add, st.home); await S(700)
      for (const [n, src] of st.set) {
        const there = fieldsOf(steps().at(-1)).fields.some((f) => f.name === n.trim())
        if (!there) await addField(n, src); else if (src?.choice) await setChoice(n.trim(), src.choice); else { press(await show(await icon(n.trim()))); await fill(src) }
      }
    } else if (st.notify) {
      await choose(/^Send notification to/); await S(700)
      if (!choices().some((e) => txt(e) === "Specific people")) { press(await show(await inEd((b) => b.filter((e) => txt(e) === "Select recipients").pop(), '"Select recipients"'))); await S(600) }
      await choose("Specific people"); await S(700)
      if (!choices().some((e) => txt(e) === st.notify)) { press(await show(await inEd((b) => b.filter((e) => /^Select up to/.test(txt(e))).pop(), "the people list"))); await S(700) }
      await choose(st.notify); await S(300); await calm()
      if (st.message) { press(await show(await inEd((b) => b.filter((e) => label(e) === "Formulas").pop(), "the message's formula icon"))); await fill(st.message) }
    } else if (st.open) {
      await choose(/^Open page/); await S(900)
      if (!choices().some((e) => txt(e) === st.open)) { const b = all("[role=button]", steps().at(-1)).filter((e) => txt(e) && !label(e)); press(await show(b.find((e) => /^(Select|Choose)/.test(txt(e))) ?? b.at(-2) ?? b[0])); await S(900) }
      await choose(st.open); await S(600); await calm()
      const want = `Open ${st.open} in ${st.in}`
      if (fieldsOf(steps().at(-1)).title !== want) { press(await show(all("[role=button]", steps().at(-1)).filter((e) => txt(e) && !label(e)).at(-1))); await S(700); await choose(st.in); await S(400); await calm() }
    } else stop("This kind of step isn't supported yet.")
  }
  /** Closes an automation without keeping anything. */
  const leave = async () => {
    if (dialog()) { const d = byText("Discard all changes", dialog()).pop(); if (d) { press(d); await S(300) } if (dialog()) await closeDialog().catch(() => {}) }
    const x = editor() && all("[role=button]", editor()).find((e) => txt(e) === "Cancel"); if (!x) return
    press(x); await S(900); const d = all("[role=button]").filter((e) => txt(e) === "Discard").pop(); if (d) { press(d); await S(900) }
  }
  /** Reads everything back, refills what's different, and stops if it still isn't right. */
  const settle = async (a) => {
    for (let round = 0; ; round++) {
      const got = await readSteps(); if (plainSteps(got) === plainSteps(a.steps)) break
      if (round === 2 || got.length !== a.steps.length) { const g = plainSteps(got), w = plainSteps(a.steps); let k = 0; while (k < w.length && g[k] === w[k]) k++; stop(`It didn't come out right, so it wasn't saved. Wanted ${w.slice(Math.max(0, k - 30), k + 80)} but got ${g.slice(Math.max(0, k - 30), k + 80)}`) }
      for (let i = 0; i < got.length; i++) { const w = a.steps[i].define || a.steps[i].set, g = got[i].define || got[i].set; if (!w || !g) continue; for (const [n, f] of w) { const x = g.find((y) => y[0] === n.trim()); if (typeof f === "string" && (!x || clean(x[1] || "") !== clean(f))) { await openField(i, n.trim()); await fill(f) } } }
    }
    const seenT = when().triggers; if (seenT.join() !== a.triggers.join()) stop(`The trigger came out as "${seenT.join(", ")}".`)
  }
  const lines = (e) => e.innerText.split("\n").map((l) => l.trim()).filter(Boolean)
  const cards = () => { const c = all("[role=button],[role=menuitem],[role=option]").filter((e) => /\b(When|Every)\b/.test(e.innerText) && lines(e).length >= 2 && e.getBoundingClientRect().width > 180); return c.filter((e) => !c.some((o) => o !== e && o.contains(e))) }
  /** The triggers as Notion words them: "Reviewed set to checked", "Page added", "Re-Read Number ≥ 1". */
  const when = () => {
    const start = all("*", editor()).filter((e) => e.children.length === 0 && txt(e) === "Do").pop()
    const t = all("[role=button]", editor()).filter((e) => txt(e) && start.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING && /\b(set to|is|is not|added|edited|contains|≥|≤|>|<|=|≠|Every|cleared)\b|[≥≤=≠<>]|^Every/.test(txt(e)) && !/^(all|any)$/.test(txt(e)))
    return { join: txt(all("[role=button]", editor()).find((e) => /^(all|any)$/.test(txt(e))) ?? document.createElement("i")) || "all", triggers: t.filter((e) => !t.some((o) => o !== e && o.contains(e))).map(txt) }
  }
  const addTrigger = async (text) => {
    press(await show(await inEd((b) => b.find((e) => /^(New trigger|Add trigger)$/.test(txt(e))), '"Add trigger"'))); await S(700)
    if (/^(Page added|Any property edited)$/.test(text)) { await choose(text); await S(500); return }
    const m = text.match(/^(.+?) (set to|is|=|≠|≥|≤|>|<) (.+)$/) ?? text.match(/^(.+?) (edited)()$/); if (!m) stop(`The trigger "${text}" isn't supported yet.`)
    const [, column, op, value] = m; await chooseColumn(column); await S(700)
    const sheet = () => all("[role=dialog]").pop()
    if (/[=≠≥≤<>]/.test(op)) {
      if (op !== "=") { press(all("[role=button]", sheet()).find((e) => txt(e) === "=")); await S(500); await choose(new RegExp(`^${op.replace(/[<>]/g, "\\$&")}`)); await S(400) }
      const i = all("input[type=number]", sheet()).pop() ?? all("input", sheet()).pop(); await type(i, value)
    } else if (op !== "edited") {
      const want = value.split(/, | or /).map((v) => v.trim().toLowerCase()), box = (e) => e.querySelector("input[type=checkbox]"), row = () => all("[role=menuitem],[role=option]", sheet())
      const anyOne = row().find((e) => /^Any option$/.test(txt(e))); if (anyOne && box(anyOne)?.checked) { press(anyOne); await S(350) }
      for (const name of row().map(txt)) { const e = row().find((x) => txt(x) === name); if (!e || /^Any option$/.test(name)) continue; const on = box(e) ? box(e).checked : !!e.querySelector("svg[class*=check]"), need = want.includes(name.toLowerCase()); if (need && !on) { press(e); await S(250) } else if (!need && on && !want.some((w) => row().some((r) => txt(r).toLowerCase() === w && box(r)?.checked && r === e)) && !box(e)?.indeterminate && !anyOne) { press(e); await S(250) } }
    }
    const done = all("[role=button]", sheet()).find((e) => txt(e) === "Done"); if (done && !editor()?.contains(done)) press(done); await S(600)
  }
  const plainSteps = (list) => JSON.stringify(list.map((s) => ({ on: s.define ? "define" : s.add ? "add " + s.add : s.notify ? "notify " + s.notify : s.open ? `open ${s.open} in ${s.in}` : s.edit, set: (s.define || s.set || [["message", s.message ?? null]]).filter(([, f]) => !s.add || f !== null).map(([n, f]) => [n.trim(), f && (f.choice ? "=" + f.choice : clean(f).replace(/\s+/g, ""))]) })))

  const tap = (key) => { for (const t of ["keydown", "keyup"]) (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(t, { key, code: key, keyCode: key === "Escape" ? 27 : 0, bubbles: true, cancelable: true })) }

  window.__ols = {
    // ---- buttons placed on a page: where do they go? They're opened through "Edit button", never pressed. ----
    /** Opens closed toggles and draws the whole page, so buttons inside them can be reached. Only changes this window. */
    async unfold() {
      const area = document.querySelector(".notion-scroller.vertical.horizontal") ?? document.querySelector(".notion-frame .notion-scroller.vertical") ?? document.scrollingElement
      for (let y = 0, i = 0; i < 40 && y < area.scrollHeight; i++, y += area.clientHeight * 0.9) { area.scrollTop = y; await S(140) }
      let opened = 0
      for (let round = 0; round < 5; round++) {
        const shut = all('[role=button][aria-expanded="false"]').filter((e) => e.closest(".notion-toggle-block, .notion-header-block, .notion-sub_header-block, .notion-sub_sub_header-block, .notion-sub_sub_sub_header-block, .notion-header_4-block") && !txt(e))
        if (!shut.length) break
        for (const e of shut.slice(0, 80)) { press(e); opened++; await S(60) }
        await S(700)
      }
      return opened
    },
    /** The tabs on this page, by name, so each one's buttons can be reached too. */
    async nextTab(i) {
      const t = all(".notion-page-content [role=tab]").filter((e) => !e.closest(".notion-collection_view-block")); if (i >= t.length) return false
      press(t[i]); await S(900); return true
    },
    async pageButton(block, fix) {
      const b = document.querySelector(`[data-block-id="${block}"]`)
      if (!b || !vis(b)) return { drawn: false }
      b.scrollIntoView({ block: "center" }); await S(180)
      const face = all("[role=button]", b).find((e) => txt(e) && !label(e)) ?? b, r = face.getBoundingClientRect(), at = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }
      for (let p = face; p && p !== document.body; p = p.parentElement) for (const t of ["pointerenter", "mouseenter"]) p.dispatchEvent(new MouseEvent(t, { ...at, bubbles: false }))
      for (const t of ["pointerover", "mouseover", "pointermove", "mousemove"]) face.dispatchEvent(new MouseEvent(t, at))
      let gear = null; for (let i = 0; i < 12 && !gear; i++) { gear = all('[role=button][aria-label="Edit button"]').find((e) => e.closest("[data-block-id]")?.getAttribute("data-block-id") === block); if (!gear) await S(70) }
      if (!gear) return { drawn: true, name: txt(face), opens: [] }
      press(gear)
      const sheet = () => all("[role=dialog]").filter((d) => all("[role=button]", d).some((x) => txt(x) === "Done") && /\bDo\b/.test(d.innerText)).pop()
      await wait(sheet, "the button's settings", 4000); await S(250)
      const opens = () => [...sheet().innerText.matchAll(/(?:^|\n)Open\s*\n([^\n]+)\nin\b/g)].map((m) => m[1].trim())
      const list = opens()
      if (fix && list.includes(fix.from)) {
        press(all("[role=button]", sheet()).find((e) => txt(e) === fix.from)); await S(700)
        const input = overlays().flatMap((o) => all("input", o)).filter((i) => i !== sheet()?.querySelector("input")).pop(); if (!input) stop("Couldn't open the page list.")
        await type(input, fix.to); await S(1600)
        // Only a page with exactly this name and nothing under it (no path), and only one of them.
        const hits = choices().filter((e) => e.innerText.trim() === fix.to); if (hits.length !== 1) { tap("Escape"); await S(300); tap("Escape"); stop(hits.length ? `There's more than one page called "${fix.to}".` : `Couldn't find the page "${fix.to}".`) }
        press(hits[0]); await S(900); const now = opens(); press(all("[role=button]", sheet()).find((e) => txt(e) === "Done")); await S(900)
        return { drawn: true, name: txt(face), opens: now, fixed: now.includes(fix.to) && !now.includes(fix.from) }
      }
      tap("Escape"); for (let i = 0; i < 10 && sheet(); i++) await S(80)
      if (sheet()) { press(all("[role=button]", sheet()).find((e) => txt(e) === "Done")); await S(400) }
      return { drawn: true, name: txt(face), opens: list }
    },
    /** Reads a button's steps and closes it. Never presses Save: an untouched formula closes with "Done". */
    async readButton(name) {
      if (dialog() || editor()) stop("Something is already open in Notion.")
      await goBack(); await openList(); await type(search(), name.trim()); await S(400)
      let p = search(); while (p && p.parentElement && p.getBoundingClientRect().height < 160) p = p.parentElement
      const hits = all(ROLES, p).filter((e) => txt(e) === name.trim()), rows = hits.filter((e) => !hits.some((o) => o !== e && o.contains(e)))
      if (rows.length !== 1) stop(`Found ${rows.length} columns called "${name}".`)
      press(rows[0])
      const openEditor = async () => { press(await wait(() => byText("Edit automation").pop(), `"Edit automation" of "${name}"`)); await wait(() => editor() && steps().length, "the button editor"); await S(1500) }
      await openEditor()
      const out = []
      try {
        for (let i = 0; i < steps().length; i++) {
          const s = fieldsOf(steps()[i]), step = { title: s.title, shown: steps()[i].innerText.replace(/\s+/g, " ").slice(0, 900), set: [] }
          for (const f of s.fields) {
            if (!f.value) { step.set.push([f.name, null, "empty"]); continue }
            const shown = txt(f.value)
            const fv = () => fieldsOf(steps()[i]).fields.find((x) => x.name === f.name)?.value
            for (let k = 0; k < 30 && !fv(); k++) await S(100)
            if (!fv()) stop(`Couldn't read "${f.name}" in this button.`)
            await show(fv()); press(fv()); await S(400); noConvert()
            for (let k = 0; k < 25 && !dialog(); k++) await S(100)
            if (!dialog()) { 
              step.set.push([f.name, null, "not a formula: " + shown, choices().map(txt).slice(0, 12)]); tap("Escape"); await S(700)
              if (!editor()) await openEditor()
              continue
            }
            await S(350)
            const src = clean(await read()), b = all("[role=button]", dialog()).map(txt)
            if (b.includes("Save") || b.includes("Discard all changes")) stop("Notion thinks a formula changed, so reading stopped.")
            press(all("[role=button]", dialog()).find((e) => txt(e) === "Done")); await wait(() => !dialog(), "the closed formula"); await S(250)
            step.set.push([f.name, src])
          }
          out.push(step)
        }
      } finally { const c = editor() && all("[role=button]", editor()).find((e) => label(e) === "Close"); if (c && !dialog()) { press(c); await S(900) } }
      return out
    },
    /** Changes one formula inside an existing button. `steps` is the whole button as it should be read now; anything else stops it. */
    async fixButton(name, stepsNow, at, field, to) {
      if (dialog() || editor()) stop("Something is already open in Notion.")
      await goBack(); await openList(); await type(search(), name.trim()); await S(400)
      let p = search(); while (p && p.parentElement && p.getBoundingClientRect().height < 160) p = p.parentElement
      const hits = all(ROLES, p).filter((e) => txt(e) === name.trim()), rows = hits.filter((e) => !hits.some((o) => o !== e && o.contains(e)))
      if (rows.length !== 1) stop(`Found ${rows.length} columns called "${name}".`)
      press(rows[0]); press(await wait(() => byText("Edit automation").pop(), '"Edit automation"'))
      await wait(() => editor() && steps().length, "the button editor"); await S(1500)
      const close = async () => { const c = editor() && all("[role=button]", editor()).find((e) => label(e) === "Close"); if (c) { press(c); await S(900) } }
      const wanted = JSON.parse(JSON.stringify(stepsNow)), list = wanted[at].define || wanted[at].set, one = list.find((x) => x[0] === field), from = one[1]
      if (plainSteps(await readSteps()) !== plainSteps(stepsNow)) { await close(); stop("The button isn't what was expected, so nothing was changed.") }
      one[1] = to
      await openField(at, field); await fill(to)
      if (plainSteps(await readSteps()) !== plainSteps(wanted)) { await openField(at, field); await fill(from); await close(); stop("The change didn't come out right, so the old formula was put back.") }
      press(all("[role=button]", editor()).filter((e) => txt(e) === "Save").pop()); await wait(() => !editor(), "the saved button", 12000); await S(1200)
      return { saved: true }
    },
    // ---------------- automations: like buttons, with a name, an on/off switch and triggers ----------------
    async listAutomations(full) {
      if (editor()) stop("Something is already open in Notion.")
      await goBack(); for (let t = 0; t < 3 && !byText("Edit properties").length; t++) { press((await wait(() => all("[role=button][aria-label=Settings]").length && all("[role=button][aria-label=Settings]"), "the database settings", 20000)).pop()); for (let k = 0; k < 25 && !byText("Edit properties").length; k++) await S(100) }
      const row = await wait(() => all(ROLES).filter((e) => /^Automations( \d+)?$/.test(txt(e))).pop(), '"Automations"'); const n = Number(txt(row).match(/\d+/)?.[0] ?? 0)
      // With none, pressing it would start a blank new one.
      if (!n) return []
      press(row); await S(1300)
      for (let k = 0; k < 30 && n && cards().length < n; k++) await S(120)
      return full ? cards().map(lines) : cards().map((e) => lines(e)[0])
    },
    // Several automations can share a name ("NPC"), so they're opened by their place in the list.
    async readAutomation(i, name) {
      const c = cards(); if (!c[i] || lines(c[i])[0] !== name) stop(`Couldn't find the automation "${name}".`)
      press(await show(c[i])); await wait(() => editor() && steps().length, "the automation"); await S(1200)
      strict = true
      try { const sw = all("[role=switch]", editor())[0]; return { name, on: sw ? sw.getAttribute("aria-checked") !== "false" : true, ...when(), steps: await readSteps() } }
      finally { strict = false; await leave() }
    },
    /** Changes an automation that's already there. What's the same stays; from the first different step on, steps are made again. Cancelled unless it all reads back right. */
    async editAutomation(i, name, a) {
      const c = cards(); if (!c[i] || lines(c[i])[0] !== name) stop(`Couldn't find the automation "${name}".`)
      press(await show(c[i])); await wait(() => editor() && steps().length, "the automation"); await S(1200)
      try {
        const now = when(), got = await readSteps(), shape = (x) => JSON.stringify([x.define ? "define" : x.add ? "add " + x.add : x.edit ? "edit " + x.edit : x, (x.define || x.set || []).map(([n, f]) => [n.trim(), f?.choice ?? "formula"])])
        const same = plainSteps(got) === plainSteps(a.steps) && now.triggers.join() === a.triggers.join()
        if (same && name === a.name) { await leave(); return { same: true } }
        if (name !== a.name) await type(editor().querySelector("input"), a.name)
        const remove = async (more, what) => { press(await show(more)); await S(600); const e = choices().find((x) => /^(Delete|Remove)\b/.test(txt(x))); if (!e) stop(`Couldn't remove ${what}. Notion offered: ${choices().map(txt).join(", ")}`); press(e); await S(700) }
        if (now.triggers.join() !== a.triggers.join()) {
          const start = () => all("*", editor()).filter((e) => e.children.length === 0 && txt(e) === "Do").pop()
          const mores = () => all("[role=button]", editor()).filter((e) => label(e) === "More" && start().compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING)
          for (let k = mores().length; k > 0; k--) await remove(mores().pop(), "a trigger")
          for (const t of a.triggers) await addTrigger(t)
        }
        let k = 0; while (k < got.length && k < a.steps.length && shape(got[k]) === shape(a.steps[k])) k++
        for (let n = steps().length; n > k; n--) { await remove(all("[role=button]", steps().at(-1)).find((e) => label(e) === "More"), "a step"); if (steps().length !== n - 1) stop("A step couldn't be removed.") }
        for (const st of a.steps.slice(k)) await addStep(st)
        await settle(a)
      } catch (e) { await leave(); throw e }
      press(all("[role=button]", editor()).filter((e) => /^(Done|Save|Enable)$/.test(txt(e))).pop()); await wait(() => !editor(), "the saved automation", 12000); await S(1200)
      return { edited: true }
    },
    async buildAutomation(a) {
      const fresh = () => all("[role=button],[role=menuitem]").filter((e) => /^New automation$/.test(txt(e))).pop()
      if (!fresh()) { press(await wait(() => all(ROLES).filter((e) => /^Automations( \d+)?$/.test(txt(e))).pop(), '"Automations"')); await wait(() => fresh() || editor(), '"New automation"') }
      if (!editor()) press(fresh()); await wait(editor, "the new automation"); await S(900)
      try {
        await type(editor().querySelector("input"), a.name)
        for (const t of a.triggers) await addTrigger(t)
        if (a.triggers.length > 1 && when().join !== a.join) { press(await inEd((b) => b.find((e) => /^(all|any)$/.test(txt(e))), "all or any")); await S(500); await choose(new RegExp(`^${a.join}\\b`, "i")); await S(300) }
        for (const st of a.steps) await addStep(st)
        await settle(a)
      } catch (e) { await leave(); throw e }
      press(all("[role=button]", editor()).filter((e) => /^(Enable|Done|Save)$/.test(txt(e))).pop()); await wait(() => !editor(), "the saved automation", 12000); await S(1200)
      return { saved: true }
    },
    /** Makes a button column if it isn't there, builds its steps, reads them all back, and only then saves. */
    async button(name, want) {
      const t0 = Date.now()
      if (dialog()) await closeDialog()
      if (editor()) { press(all("[role=button]", editor()).find((e) => label(e) === "Close")); await S(700) }
      await goBack(); await openList(); await type(search(), name)
      const panel = () => { let p = search(); while (p && p.parentElement && p.getBoundingClientRect().height < 160) p = p.parentElement; return p }
      const row = () => { const r = all(ROLES, panel()).filter((e) => txt(e) === name); return r.filter((e) => !r.some((o) => o !== e && o.contains(e))) }
      await S(400)
      if (row().length > 1) stop(`There are ${row().length} columns called "${name}".`)
      if (row().length) press(row()[0])
      else {
        await type(search(), ""); press(await wait(() => all(ROLES, panel()).filter((e) => /^New property/.test(txt(e))).pop(), '"New property"'))
        const input = await wait(() => all("input").find((i) => /Property name/i.test(i.placeholder)), "the new property's name"); await type(input, name)
        let p = input; while (p.parentElement && p.getBoundingClientRect().height < 160) p = p.parentElement
        press(await show(await wait(() => all(ROLES, p).find((e) => txt(e) === "Button"), "the Button type"))); await S(1200)
      }
      press(await wait(() => byText("Edit automation").pop(), `"Edit automation" of "${name}"`))
      await wait(editor, "the button editor"); await S(1300)
      if (steps().length) {
        if (plainSteps(await readSteps()) !== plainSteps(want)) { press(all("[role=button]", editor()).find((e) => label(e) === "Close")); stop(`"${name}" already has other steps, so it was left alone.`) }
        // Saved again, in case these steps were only kept as a draft.
        press(all("[role=button]", editor()).filter((e) => txt(e) === "Save").pop()); await wait(() => !editor(), "the saved button", 12000); await S(800); return { same: true, ms: Date.now() - t0 }
      }
      const giveUp = async (m) => { if (dialog()) await closeDialog().catch(() => {}); const c = editor() && all("[role=button]", editor()).find((e) => label(e) === "Close"); if (c) press(c); stop(m) }
      try { for (const st of want) await addStep(st) } catch (e) { await giveUp(e.message) }
      // A formula typed right after a step appears can get lost, so everything is read back and refilled where needed.
      for (let round = 0; round < 3; round++) {
        const got = await readSteps(); if (plainSteps(got) === plainSteps(want)) {
          press(all("[role=button]", editor()).filter((e) => txt(e) === "Save").pop()); await wait(() => !editor(), "the saved button", 12000); await S(800)
          return { saved: true, steps: want.length, ms: Date.now() - t0 }
        }
        if (got.length !== want.length) break
        for (let i = 0; i < want.length; i++) { const w = want[i].define || want[i].set, g = got[i].define || got[i].set; for (const [n, f] of w) { const x = g.find((y) => y[0] === n.trim()); if (!x || clean(x[1] || "").replace(/\s+/g, "") !== clean(f).replace(/\s+/g, "")) { await openField(i, n.trim()); await fill(f) } } }
      }
      const got = plainSteps(await readSteps()), exp = plainSteps(want); let k = 0; while (k < exp.length && got[k] === exp[k]) k++
      await giveUp(`"${name}" didn't come out exactly right, so it wasn't saved. Wanted ${exp.slice(Math.max(0, k - 30), k + 70)} but got ${got.slice(Math.max(0, k - 30), k + 70)}`)
    },
    state() {
      if (all("input[type=email]").length || /\/(login|signup)/.test(location.pathname)) return "login"
      // Signed in, but this account or workspace can't open the page.
      if (/^(Page not found|This page (doesn't|does not) exist|You (don't|do not) have access|Request access)/m.test(document.body?.innerText?.slice(0, 4000) ?? "") && !all("[role=button][aria-label=Settings]").length) return "noaccess"
      if (all("[role=button][aria-label=Settings]").length || all(".notion-page-content, .notion-page-block, .notion-selectable").length > 1) return "ready"
      return "loading"
    },
    title: () => document.title,
    // Moves to another database without reloading, so Notion remembers the ones it has already seen.
    async go(id, title) {
      if (dialog()) await closeDialog()
      if (!location.pathname.replace(/-/g, "").includes(id)) { history.pushState({}, "", "/p/" + id); window.dispatchEvent(new PopStateEvent("popstate", { state: {} })) }
      await wait(() => document.title.includes(title), `the ${title} database`, 25000)
      await wait(() => all("[role=button][aria-label=Settings]").length, "the database settings", 25000)
      await S(500)
    },
    at: (id, title) => location.pathname.replace(/-/g, "").includes(id) && document.title.includes(title),
    async formula(column, formula) {
      const t0 = Date.now()
      if (dialog()) await closeDialog()
      await goBack(); await openList()
      const name = column.trim()
      await type(search(), name)
      // Only inside the settings panel: a table behind it shows the same names in its header.
      const panel = () => { let p = search(); while (p && p.parentElement && p.getBoundingClientRect().height < 160) p = p.parentElement; return p?.getBoundingClientRect().width < 620 ? p : null }
      const hits = () => (panel() ? all(ROLES, panel()) : []).filter((e) => txt(e) === name.replace(/\s+/g, " ") && !e.querySelector("input"))
      const found = await wait(() => hits().length && hits(), `the "${name}" column`)
      // Nested elements of one row count once.
      const rows = found.filter((e) => !found.some((o) => o !== e && o.contains(e)))
      const exact = rows.length > 1 ? rows.filter((e) => [...e.querySelectorAll("*")].some((x) => x.children.length === 0 && x.textContent === column)) : rows
      if (exact.length !== 1) stop(`There are ${rows.length} columns called "${name}", so nothing was changed.`)
      press(exact[0])
      press(await wait(() => byText("Edit formula").pop(), `"Edit formula" for "${name}"`))
      await wait(dialog, "the formula editor"); await S(500)
      let got = { back: "", ok: false }
      for (let i = 0; i < 4; i++) { await paste(formula); got = await landed(formula); if (got.ok) break; await S(600) }
      const back = got.back
      if (!got.ok) { const d = byText("Discard all changes", dialog()).pop(); if (d) press(d); await S(300); await closeDialog(); let k = 0; const a = clean(formula), b = clean(back || box().innerText); while (k < a.length && a[k] === b[k]) k++; stop(`The pasted formula came out different, so it was discarded. At ${k}: sent ${JSON.stringify(a.slice(Math.max(0, k - 12), k + 28))}, got ${JSON.stringify(b.slice(Math.max(0, k - 12), k + 28))}`) }
      // While Notion is still loading a linked database it can't link names from it. The error then goes away by itself,
      // or, when the text came in too early, after pasting again.
      let bad = problem()
      for (let i = 0; i < 4 && bad; i++) {
        for (let k = 0; k < 6 + i && bad; k++) { await S(250); bad = problem() }
        let left = bad && loose().length ? await relink() : 0
        await S(500); bad = problem()
        if (bad && left) { await paste(formula); await S(400); bad = problem() }
      }
      for (let i = 0; i < 40 && bad && (await repick()); i++) { for (let k = 0; k < 8 && problem() === bad; k++) await S(250); bad = problem(); if (bad && loose().length) { await relink(); bad = problem() } }
      if (!bad && !(await landed(formula)).ok) bad = "the formula changed while it was being checked."
      if (bad && window.__olsDebug) { const m = bad.match(/\[(\d+),\s*(\d+)\]$/), t = box().innerText; bad += " ##" + JSON.stringify(m ? t.slice(+m[1] - 25, +m[2] + 25) : "") + " chips:" + box().querySelectorAll('[contenteditable="false"]').length + " len:" + t.length + " repick:" + (window.__olsRepick || "") }
      if (bad) { const d = byText("Discard all changes", dialog()).pop(); if (d) press(d); await S(300); await closeDialog(); stop(`Notion says: ${bad}`) }
      await S(200); await closeDialog()
      return { ms: Date.now() - t0 }
    },
  }
  return "ready"
})()
