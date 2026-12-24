const $ = (q) => document.querySelector(q);
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) =>
  `<img alt="" width="17" height="17" src="../node_modules/lucide-static/icons/${name}.svg">`;
const btn = (action, label, i = "", cls = "", id = "") =>
  `<button data-action="${action}" data-id="${esc(id)}" class="${cls}">${i ? icon(i) : ""}${label}</button>`;
const ai = (p) => (p === "codex" ? "Codex" : "Claude Code");
const expandedChildren = new Set();
let showExec = false;
let showPendingCodex = false;
// Keep the full snapshot in the collector so later history can confirm hooks.
function visibleSessions(data) {
  if (showPendingCodex) return data.sessions;
  const linked = new Set([
    ...data.tasks.map((t) => t.sessionId),
    ...data.completedNext.map((n) => n.sessionId),
    ...data.sessions.map((s) => s.parentSessionId),
  ]);
  return data.sessions.filter(
    (s) =>
      s.provider !== "codex" ||
      s.kind !== "normal" ||
      !s.lastObservedAt ||
      s.title ||
      s.sourceUpdatedAt ||
      s.archived !== null ||
      s.displayName ||
      s.assignmentMode === "manual" ||
      s.notes.free ||
      s.notes.next ||
      s.nextItems.length ||
      linked.has(s.id) ||
      drafts.has(s.id),
  );
}
try {
  showExec = localStorage.getItem("awh-show-exec") === "true";
} catch {}
const ordinaryList = () =>
  !["review", "unread", "next", "tasks", "settings"].includes(view);
const treeList = () => ordinaryList() && !query && !filter;
const when = (t) =>
  t
    ? new Date(t).toLocaleString("ja-JP", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "未観測";
const status = {
  unknown: "未観測",
  observed: "応答を観測",
  running: "処理中",
  waiting: "承認待ち",
};
const drafts = new Map(),
  marks = new Map();
let reports = [],
  state,
  view = "review",
  selected,
  query = "",
  filter = "",
  detail = false,
  undo,
  timeout,
  epoch = 0;
const nav = [
  ["review", "要確認", "inbox"],
  ["unread", "未読", "mail"],
  ["all", "すべて", "layers"],
  ["none", "未分類", "folder-input"],
  ["next", "次回メモ", "notebook-pen"],
  ["tasks", "タスク", "list-checks"],
];
const project = (id) =>
  state.projects.find((p) => p.id === id)?.name || "未分類";
const projectColors = new Map();
function assignProjectColors(projects) {
  const colors = Object.keys(palette);
  const counts = Object.fromEntries(colors.map((color) => [color, 0]));
  for (const { id } of projects) {
    if (!projectColors.has(id)) {
      try {
        const saved = localStorage.getItem(colorKey(id));
        if (colors.includes(saved) || isHex(saved))
          projectColors.set(id, saved);
      } catch {}
    }
    const current = projectColors.get(id);
    const preset = colors.find((c) => palette[c].hex === colorHex(current));
    if (preset) counts[preset]++;
  }
  let failed = false;
  for (const { id } of projects) {
    if (projectColors.has(id)) continue;
    const least = Math.min(...Object.values(counts));
    const color = colors.find((c) => counts[c] === least);
    counts[color]++;
    projectColors.set(id, color);
    try {
      localStorage.setItem(colorKey(id), color);
    } catch {
      failed = true;
    }
  }
  if (failed) message("プロジェクトの色を保存できませんでした。", true);
}
function projectDot(id) {
  const hex = colorHex(projectColors.get(id));
  return hex
    ? `<i class="projectDot" data-hex="${hex}" aria-hidden="true"></i>`
    : "";
}
function paintDots(root) {
  for (const dot of root.querySelectorAll(".projectDot[data-hex]"))
    dot.style.backgroundColor = dot.dataset.hex;
}
const projectLabel = (id) => projectDot(id) + esc(project(id));
function colorPicker(p) {
  const current = projectColors.get(p.id);
  const choices = Object.entries(palette).map(
    ([color, { name }]) =>
      `<option value="${color}" ${color === current ? "selected" : ""}>${name}</option>`,
  );
  if (isHex(current))
    choices.push(
      `<option selected disabled value="${current}">${current}</option>`,
    );
  return `<label>色 <select id="color-${esc(p.id)}" data-project-color="${esc(p.id)}" aria-label="${esc(p.name)}の色">${choices.join("")}<option value="custom">カスタム…</option></select></label>`;
}
function saveColor(id, value) {
  try {
    localStorage.setItem(colorKey(id), value);
    projectColors.set(id, value);
    return true;
  } catch {
    const error = "プロジェクトの色を保存できませんでした。";
    if (colorDialog.open) $("#colorError").textContent = error;
    else message(error, true);
    return false;
  }
}
const colorDialog = $("#colorDialog"),
  picker = $("#colorPicker"),
  hexInput = $("#colorHex"),
  channels = [$("#colorR"), $("#colorG"), $("#colorB")];

function syncColor(source) {
  let hex = picker.value;
  const fromRGB = channels.includes(source);
  if (source === hexInput) {
    hex = hexInput.value.trim();
    if (!hex.startsWith("#")) hex = "#" + hex;
  } else if (fromRGB) {
    hex = channels.every((input) => input.value !== "" && input.validity.valid)
      ? "#" +
        channels
          .map((input) => input.valueAsNumber.toString(16).padStart(2, "0"))
          .join("")
      : "";
  }
  const valid = isHex(hex);
  $("#colorSave").disabled = !valid;
  $("#colorError").textContent = valid
    ? ""
    : fromRGB
      ? "RGB は 0〜255 の整数で入力してください。"
      : "HEX は #FF5733 のように16進数6桁で入力してください。";
  if (!valid) return;
  if (source !== picker) picker.value = hex;
  if (source !== hexInput) hexInput.value = hex.toUpperCase();
  if (!fromRGB)
    channels.forEach((input, i) => {
      input.value = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
    });
  $("#colorPreview").style.backgroundColor = hex;
}
function editColor(id) {
  colorDialog.dataset.project = id;
  $("#colorName").textContent = project(id);
  picker.value = colorHex(projectColors.get(id));
  syncColor(picker);
  colorDialog.showModal();
}
colorDialog.addEventListener("input", (event) => syncColor(event.target));
$("#colorCancel").addEventListener("click", () => colorDialog.close());
$("#colorSave").addEventListener("click", () => {
  if (!saveColor(colorDialog.dataset.project, picker.value.toUpperCase()))
    return;
  colorDialog.close();
  render();
});
const find = (id) => state.sessions.find((s) => s.id === id);
const needs = (s) => s.attention || s.status === "waiting";
function message(t, error = false) {
  const out = $("output");
  out.textContent = t;
  out.className = error ? "error" : "show";
  clearTimeout(timeout);
  timeout = setTimeout(() => (out.className = ""), 4500);
}
async function call(op, args) {
  const r = await hub.call(op, args);
  if (!r.ok) throw Error();
  return r.value;
}
function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch {
      message(
        "操作できませんでした。変更の競合や保存先を確認してください。",
        true,
      );
    }
  };
}
let pendingSession;
async function refresh() {
  const version = ++epoch;
  const data = await call("state");
  if (version !== epoch) return;
  if (!state && data.setup.pending) {
    view = "settings";
    step = data.projects.length ? 2 : 1;
  }
  state = { ...data, sessions: visibleSessions(data) };
  assignProjectColors(data.projects);
  resetMissingTargets();
  if (pendingSession && !$("dialog[open]") && !taskDrag) {
    const target = pendingSession;
    pendingSession = null;
    const row = find(target.id);
    if (
      !row ||
      data.discoveryRoot?.mode !== "registered" ||
      data.discoveryRoot.paused.includes(row.sourceProjectId)
    ) {
      render();
      message("このセッションは現在表示できません。", true);
      return;
    }
    const destination = target.view === "all" ? "all" : "unread";
    navigate(destination, row.id);
    if (selected === row.id) {
      $(".current .session")?.scrollIntoView({ block: "nearest" });
      $("main article").scrollTop = 0;
      await markRead(row, target.statusRevision);
      if (selected === row.id && view === destination && detail)
        $("#sessionHeading").focus({ preventScroll: true });
    }
    return;
  }
  render();
}
function options(id) {
  return [{ id: "", name: "未分類" }, ...state.projects]
    .map(
      (p) =>
        `<option value="${p.id}" ${p.id === (id || "") ? "selected" : ""}>${esc(p.name)}</option>`,
    )
    .join("");
}
function sidebar() {
  const counts = {
    review: state.sessions.filter(needs).length,
    unread: state.sessions.filter((s) => s.unread).length,
    next: state.sessions.reduce((n, s) => n + pending(s).length, 0),
  };
  const link = ([id, name, i], count = "") =>
    btn(
      "nav",
      `${projectDot(id)}<span>${esc(name)}</span><small${id === "unread" && count ? ' class="unreadCount"' : ""}>${count}</small>`,
      i,
      view === id ? "active" : "",
      id,
    );
  return `<aside><div class="brand">AI Work Hub<small>この Mac の作業一覧</small></div><nav>${nav.map((n) => link(n, counts[n[0]])).join("")}</nav><h4>プロジェクト</h4><nav>${state.projects.map((p) => link([p.id, p.name, ""])).join("")}${btn("folder", "フォルダを追加", "plus", "subtle")}</nav><footer>${link(["settings", "連携状況", "settings-2"], providers.some((p) => health(p).alert) ? "!" : "")}</footer></aside>`;
}
function rows() {
  // Keep the opened detail in place when its unread badge disappears.
  const matches = state.sessions.filter(
    (s) =>
      (view === "review"
        ? needs(s)
        : view === "unread"
          ? s.unread || (detail && s.id === selected)
          : view === "all"
            ? true
            : view === "next"
              ? pending(s).length
              : view === "none"
                ? !s.projectId
                : s.projectId === view) &&
      (!treeList() || showExec || s.kind !== "exec") &&
      (!filter ||
        s.provider === filter ||
        s.status === filter ||
        (s.status === "running" && filter === "running-" + s.provider)) &&
      [
        label(s),
        s.title,
        s.nativeId,
        project(s.projectId),
        view === "next"
          ? pending(s)
              .map((x) => x.text)
              .join(" ")
          : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  if (!treeList()) return matches;
  const byId = new Map(matches.map((s) => [s.id, s]));
  const parentOf = new Map();
  for (const s of matches) {
    if (s.kind !== "subagent" || !s.parentSessionId) continue;
    const seen = new Set([s.id]);
    let cursor = s,
      valid = true;
    while (cursor.parentSessionId && byId.has(cursor.parentSessionId)) {
      if (seen.has(cursor.parentSessionId)) {
        valid = false;
        break;
      }
      const parent = byId.get(cursor.parentSessionId);
      if (parent.provider !== s.provider) {
        valid = false;
        break;
      }
      seen.add(parent.id);
      cursor = parent;
    }
    if (valid && byId.has(s.parentSessionId))
      parentOf.set(s.id, s.parentSessionId);
  }
  const children = new Map();
  for (const s of matches) {
    const parent = parentOf.get(s.id);
    if (!parent) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(s);
  }
  const descendants = (id) =>
    (children.get(id) || []).flatMap((child) => [
      child,
      ...descendants(child.id),
    ]);
  const output = [];
  function visit(s, depth) {
    const nested = descendants(s.id);
    output.push({
      ...s,
      treeDepth: depth,
      parentOutsideList: s.parentSessionId && !byId.has(s.parentSessionId),
      invalidParent:
        s.parentSessionId && byId.has(s.parentSessionId) && !parentOf.has(s.id),
      childrenCount: nested.length,
      childrenUnread: nested.filter((child) => child.unread).length,
      childrenAttention: nested.filter(needs).length,
      childrenRunning: nested.filter((child) => child.status === "running")
        .length,
    });
    if (expandedChildren.has(s.id))
      for (const child of children.get(s.id) || []) visit(child, depth + 1);
  }
  for (const s of matches) if (!parentOf.has(s.id)) visit(s, 0);
  return output;
}
function runningSummary() {
  const box = $("#runningSummary");
  const buttons = providers
    .map((provider) => {
      const count = state.sessions.filter(
        (s) => s.provider === provider && s.status === "running",
      ).length;
      if (!count) return "";
      const active = view === "all" && filter === "running-" + provider;
      return `<button type="button" class="running ${provider}" data-action="runningAI" data-id="${provider}" aria-pressed="${active}" title="${ai(provider)} で処理中のセッションを表示（最後に受信した通知に基づく）">${ai(provider)} 処理中 ${count}件</button>`;
    })
    .join("");
  if (box.innerHTML !== buttons) box.innerHTML = buttons;
  box.hidden = !buttons;
}
const runningBadge = (s) =>
  `<em class="running ${s.provider}">${ai(s.provider)} 処理中</em>`;
function badge(s) {
  const attention = s.attention ? "<em>確認待ち</em>" : "";
  if (s.status === "running") return attention + runningBadge(s);
  return (
    attention +
    (s.attention && s.status === "observed"
      ? ""
      : `<em class="${s.status}">${status[s.status]}</em>`)
  );
}
const completedDialog = $("#completed");
let completedScope = "";
const memoDialog = $("#memoDialog");
let memoEdit,
  savingMemo = false;
const pending = (s) => s.nextItems;
function checklist(s) {
  return pending(s)
    .map(
      ({ id, text }) => `<div class="memoEntry" data-owner="${esc(s.id)}">
 <label class="memoItem"><input type="checkbox" data-complete="${esc(id)}" data-session="${esc(s.id)}" data-revision="${s.noteRevision}"><span>${esc(text)}</span></label>
 <div class="memoTools">${btn("copyNext", "コピー", "copy", "", id)}${btn("editNext", "編集", "pencil", "", id)}${btn("deleteNext", "削除", "trash-2", "", id)}</div></div>`,
    )
    .join("");
}
function openMemo(action, s, itemId, choose = false) {
  const target = $("#memoTarget");
  target.hidden = !choose;
  $("#memoSession").hidden = choose;
  if (choose) {
    target.innerHTML =
      '<option value="">保存先のセッションを選択</option>' +
      state.sessions
        .map(
          (row) =>
            `<option value="${esc(row.id)}">${esc(project(row.projectId))} · ${ai(row.provider)} · ${esc(label(row))}（${esc(row.nativeId.slice(-6))}）</option>`,
        )
        .join("");
    target.value = s?.id || "";
  }
  const item =
    action === "addNext" ? null : pending(s).find((x) => x.id === itemId);
  if (!item && action !== "addNext") throw Error();
  memoEdit = {
    action,
    id: s?.id,
    itemId: item?.id,
    expectedRevision: s?.noteRevision,
    mutationId: crypto.randomUUID(),
  };
  const deleting = action === "deleteNext",
    field = $("#memoText"),
    ok = $("[data-action=confirmMemo]");
  $("#memoTitle").textContent = deleting
    ? "この次回メモを削除しますか？"
    : item
      ? "次回メモを編集"
      : "次回メモを追加";
  $("#memoSession").textContent = s ? label(s) : "";
  $("#memoHelp").textContent = deleting
    ? "削除すると完了履歴にも残りません。"
    : "改行しても1つの項目として保存されます。";
  $("#memoError").textContent = "";
  field.value = item?.text || "";
  field.hidden = deleting;
  $("#memoPreview").hidden = !deleting;
  $("#memoPreview").textContent = deleting ? item.text : "";
  ok.textContent = deleting ? "削除する" : item ? "変更を保存" : "追加する";
  ok.className = deleting ? "danger" : "primary";
  memoDialog.showModal();
  (deleting ? $("[data-action=cancelMemo]") : field).focus();
}
memoDialog.addEventListener("input", () => {
  $("#memoError").textContent = "";
});
memoDialog.addEventListener("cancel", (e) => {
  if (savingMemo) e.preventDefault();
});
async function submitMemo() {
  if (savingMemo || !memoDialog.open) return;
  const { action, ...payload } = memoEdit,
    error = $("#memoError"),
    field = $("#memoText");
  if (!$("#memoTarget").hidden) {
    const row = find($("#memoTarget").value);
    if (!row) {
      error.textContent = "保存先のセッションを選んでください。";
      $("#memoTarget").focus();
      return;
    }
    payload.id = row.id;
    payload.expectedRevision = row.noteRevision;
  }
  if (action !== "deleteNext") {
    payload.text = field.value;
    if (!payload.text.trim() || [...payload.text].length > 20000) {
      error.textContent =
        "空白以外の文字を含め、2万文字以内で入力してください。";
      field.focus();
      return;
    }
  }
  savingMemo = true;
  const buttons = memoDialog.querySelectorAll("button");
  for (const b of buttons) b.disabled = true;
  field.readOnly = true;
  try {
    await writeNext(action, payload);
    memoDialog.close();
    message(
      action === "deleteNext"
        ? "次回メモを削除しました"
        : action === "editNext"
          ? "次回メモを更新しました"
          : "次回メモを追加しました",
    );
  } catch {
    error.textContent =
      "保存できませんでした。入力内容を控え、最新のメモを確認してください。";
  } finally {
    savingMemo = false;
    for (const b of buttons) b.disabled = false;
    field.readOnly = false;
  }
}
async function writeNext(action, payload) {
  const { revision } = await call(action, payload);
  const draft = drafts.get(payload.id);
  if (draft?.expectedRevision === payload.expectedRevision)
    draft.expectedRevision = revision;
  await refresh();
}
function historyLink(id = "") {
  const n = state.completedNext.filter(
    (item) => !id || item.sessionId === id,
  ).length;
  return btn(
    "showCompleted",
    "完了済み（" + n + "）",
    "history",
    "memoHistory",
    id,
  );
}
function unreadBadge(s) {
  return s.unread ? '<span class="unreadBadge">未読</span>' : "";
}
function unreadDot(s) {
  return s.unread ? '<span class="unreadDot" aria-hidden="true"></span>' : "";
}
function nextRow(s) {
  return `<div class="memoGroup ${s.id === selected ? "current" : ""}"><div class="memoSessionTitle">${btn("session", `${unreadDot(s)}${unreadBadge(s)}<b>${esc(label(s))}</b><div>${ai(s.provider)} · ${projectLabel(s.projectId)}</div>${s.status === "running" ? runningBadge(s) : ""}`, "", "session", s.id)}${desktopOpenButton(s)}${titleCopyButton(label(s))}</div>${checklist(s)}</div>`;
}
function noteEditor(s) {
  return `<div class="line wrap memoTitle"><strong>次回メモ</strong><span class="spacer"></span>${historyLink(s.id)}${btn("addNext", "追加", "plus", "accent", s.id)}</div>
 ${checklist(s) || "<p>未完了の次回メモはありません。</p>"}`;
}
let completedRows;
function drawCompleted() {
  const items = state.completedNext.filter(
    (item) => !completedScope || item.sessionId === completedScope,
  );
  $("#completedScope").textContent = completedScope
    ? label(find(completedScope))
    : "すべてのセッション";
  const rows =
    items
      .map((item) => {
        const s = find(item.sessionId);
        return `<div class="completedRow"><div><small>${esc(label(s))} · ${projectLabel(s.projectId)}</small><div class="completedText">${esc(item.text)}</div><small>${esc(new Date(item.completedAt).toLocaleString("ja-JP"))} 完了</small></div><section class="completedTools">${btn("copyNext", "コピー", "copy", "", item.id)}${btn("reopenNext", "未完了に戻す", "undo-2", "", item.id)}</section></div>`;
      })
      .join("") || "<p>完了した次回メモはありません。</p>";
  const body = $("#completedItems");
  if (completedRows !== rows) {
    body.innerHTML = rows;
    paintDots(body);
    completedRows = rows;
  }
}
async function changeNext(s, action, payload) {
  const error = $("#completedError");
  error.textContent = "";
  const warn = (t) =>
    completedDialog.open ? (error.textContent = t) : message(t, true);
  if (!s) return;
  try {
    await writeNext(action, {
      id: s.id,
      expectedRevision: s.noteRevision,
      ...payload,
      mutationId: crypto.randomUUID(),
    });
  } catch {
    warn("変更できませんでした。最新のメモを確認してください。");
    await refresh();
  }
}

function sessionRow(s) {
  const nested = s.childrenCount
    ? `<button class="childToggle" data-action="toggleChildren" data-id="${esc(s.id)}" aria-expanded="${expandedChildren.has(s.id)}">${expandedChildren.has(s.id) ? "▾" : "▸"} サブエージェント ${s.childrenCount}件${s.childrenUnread ? " · 未読 " + s.childrenUnread + "件" : ""}${s.childrenAttention ? " · 要確認 " + s.childrenAttention + "件" : ""}${s.childrenRunning ? " · 処理中 " + s.childrenRunning + "件" : ""}</button>`
    : "";
  const type =
    s.kind === "exec"
      ? " · コマンド実行"
      : s.kind === "subagent"
        ? " · サブエージェント" +
          (!s.parentSessionId
            ? "（親の記録なし）"
            : s.parentOutsideList
              ? "（親は別の一覧）"
              : s.invalidParent
                ? "（親子関係を確認できません）"
                : "")
        : "";
  return `<div class="sessionTree depth-${Math.min(s.treeDepth || 0, 4)}"><div class="row ${s.id === selected ? "current" : ""}"><input aria-label="${esc(label(s))}を選択" type="checkbox" data-mark="${s.id}" ${marks.has(s.id) ? "checked" : ""}>${btn("session", `${unreadBadge(s)}<b>${esc(label(s))}</b><div>${ai(s.provider)}　·　${projectLabel(s.projectId)}${type}</div><div class="line sessionStatus">${badge(s)}<time>${when(s.lastObservedAt || s.sourceUpdatedAt)}${unreadDot(s)}</time></div>`, "", "session", s.id)}${desktopOpenButton(s)}${titleCopyButton(label(s))}</div>${nested}</div>`;
}
function list(items) {
  const heading = nav.find((n) => n[0] === view)?.[1] || project(view);
  return `<section class="list"><div class="listhead"><div class="line wrap memoListHead"><h1>${esc(heading)} <small>${view === "next" ? items.reduce((n, s) => n + pending(s).length, 0) : view === "unread" ? items.filter((s) => s.unread).length : items.length}</small></h1>${view === "next" ? historyLink() + (state.sessions.length ? btn("addNext", "追加", "plus", "accent") : "") : ""}</div><div class="line"><input type="search" id="query" placeholder="セッションを検索   ⌘ K" value="${esc(query)}"><select id="filter" aria-label="絞り込み">${[
    ["", "すべて"],
    ["codex", "Codex"],
    ["claude", "Claude Code"],
    ["running", "処理中"],
    ...providers.map((p) => ["running-" + p, ai(p) + " 処理中"]),
    ["waiting", "承認待ち"],
  ]
    .map(
      ([k, l]) =>
        `<option value="${k}" ${k === filter ? "selected" : ""}>${l}</option>`,
    )
    .join("")}</select></div>
 ${ordinaryList() ? `<div class="line wrap"><label class="execVisibility"><input id="showExec" type="checkbox" ${showExec ? "checked" : ""}>コマンド実行も表示${query || filter ? "（検索・絞り込み中は表示）" : ""}</label><label class="execVisibility"><input id="showPendingCodex" type="checkbox" ${showPendingCodex ? "checked" : ""}>履歴未確認のCodexも表示</label></div>` : ""}
 ${marks.size ? `<div class="line batch">${marks.size}件<select id="batch" aria-label="一括変更先">${options()}</select>${btn("batch", "移動")}${btn("clear", "解除")}</div>` : ""}</div>
 <div class="scroll">${items.map(view === "next" ? nextRow : sessionRow).join("") || `<div class="empty">${icon("circle-check")}${filter.startsWith("running-") && !query ? ai(filter.slice(8)) + " で処理中のセッションはありません" : view === "next" && !query && !filter ? "未完了の次回メモはありません" : view === "review" && !query && !filter ? "要確認はありません" : view === "unread" && !query && !filter ? "未読はありません" : "該当するセッションはありません"}${btn("all", "すべてを見る")}</div>`}</div><div class="keys">↑ ↓ 選択　 Enter 詳細　 Esc 一覧</div></section>`;
}
const taskEditDialog = $("#taskEditDialog"),
  taskEditText = $("#taskEditText"),
  taskEditError = $("#taskEditError");
let taskEdit,
  savingTask = false;
taskEditDialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (!savingTask) closeTaskEditor();
});
taskEditText.addEventListener("input", () => {
  taskEditError.textContent = "";
});
function closeTaskEditor() {
  taskEditDialog.close();
  $(
    `[data-action="editTask"][data-id="${CSS.escape(taskEdit.original.id)}"]`,
  )?.focus();
}
async function saveTask() {
  if (savingTask || !taskEditDialog.open) return;
  const title = taskEditText.value.trim();
  if (!title) {
    taskEditError.textContent = "タスク名を入力してください。";
    return taskEditText.focus();
  }
  if (!confirmTaskChange()) return;
  savingTask = true;
  taskEditText.readOnly = true;
  const buttons = taskEditDialog.querySelectorAll("button");
  for (const button of buttons) button.disabled = true;
  try {
    try {
      const { original, projectId, sessionId } = taskEdit;
      await call("task", {
        id: original.id,
        expectedRevision: original.revision,
        title,
        projectId,
        sessionId,
      });
    } catch {
      taskEditError.textContent =
        "保存できませんでした。タスクが変更または削除された可能性があります。入力内容をコピーしてから、タスクを開き直してください。";
      taskEditText.focus();
      return refresh();
    }
    closeTaskEditor();
    await refresh();
  } finally {
    savingTask = false;
    taskEditText.readOnly = false;
    for (const button of buttons) button.disabled = false;
  }
}
const taskDeleteDialog = $("#taskDeleteDialog");
let pendingTaskDelete;
taskDeleteDialog.addEventListener("close", () => {
  if (!pendingTaskDelete) return;
  $(
    `[data-action="deleteTask"][data-id="${CSS.escape(pendingTaskDelete.id)}"]`,
  )?.focus();
  pendingTaskDelete = null;
});
let taskDrag,
  savingOrder = false;
function taskOrder(grip) {
  const row = grip.closest(".task");
  const expectedIds = [...row.parentElement.querySelectorAll(".task")].map(
    (item) => item.dataset.taskId,
  );
  return {
    sessionId: view === "tasks" ? null : selected,
    expectedIds,
    allIds: view === "tasks" ? state.tasks.map((t) => t.id) : null,
    row,
    from: expectedIds.indexOf(row.dataset.taskId),
  };
}
async function moveTask({ sessionId, expectedIds, allIds, from }, to) {
  if (savingOrder || from === to || to < 0 || to >= expectedIds.length) return;
  const ids = [...expectedIds];
  const [id] = ids.splice(from, 1);
  ids.splice(to, 0, id);
  savingOrder = true;
  try {
    if (allIds && expectedIds.length !== allIds.length) {
      const visible = new Set(expectedIds);
      let index = 0;
      await call("reorderTasks", {
        sessionId,
        expectedIds: allIds,
        ids: allIds.map((key) => (visible.has(key) ? ids[index++] : key)),
      });
    } else await call("reorderTasks", { sessionId, expectedIds, ids });
  } finally {
    try {
      await refresh();
      document
        .getElementById("grip-" + id)
        ?.scrollIntoView({ block: "nearest" });
    } finally {
      savingOrder = false;
    }
  }
}
function markTaskTarget(drag) {
  const target = document.elementFromPoint(drag.x, drag.y)?.closest(".task");
  drag.target?.classList.remove("dropBefore", "dropAfter");
  drag.target = null;
  drag.to = drag.from;
  if (
    !target ||
    target === drag.row ||
    target.parentElement !== drag.row.parentElement
  )
    return;
  const rect = target.getBoundingClientRect();
  const after = drag.y >= rect.top + rect.height / 2;
  const index = drag.expectedIds.indexOf(target.dataset.taskId);
  drag.to = index + Number(after) - Number(index > drag.from);
  if (drag.to === drag.from) return;
  drag.target = target;
  target.classList.add(after ? "dropAfter" : "dropBefore");
}
function scrollTasks() {
  const drag = taskDrag;
  if (!drag?.active) return;
  const box = drag.scroll.getBoundingClientRect();
  if (
    drag.x >= box.left &&
    drag.x <= box.right &&
    drag.y >= box.top &&
    drag.y <= box.bottom
  ) {
    const step = drag.y < box.top + 32 ? -8 : drag.y > box.bottom - 32 ? 8 : 0;
    if (step) {
      drag.scroll.scrollTop += step;
      markTaskTarget(drag);
    }
  }
  drag.frame = requestAnimationFrame(scrollTasks);
}
function stopTaskDrag() {
  const drag = taskDrag;
  if (!drag) return;
  taskDrag = null;
  cancelAnimationFrame(drag.frame);
  drag.row.classList.remove("dragging");
  drag.target?.classList.remove("dropBefore", "dropAfter");
  if (drag.grip.hasPointerCapture(drag.pointerId))
    drag.grip.releasePointerCapture(drag.pointerId);
  if (pendingSession) void guard(refresh)();
  else if (drag.redraw) render();
}
document.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest(".taskGrip");
  if (
    !grip ||
    grip.disabled ||
    !e.isPrimary ||
    e.button !== 0 ||
    savingOrder ||
    taskDrag
  )
    return;
  grip.setPointerCapture(e.pointerId);
  taskDrag = {
    ...taskOrder(grip),
    grip,
    pointerId: e.pointerId,
    scroll: grip.closest(".scroll"),
    startY: e.clientY,
  };
});
document.addEventListener("pointermove", (e) => {
  const drag = taskDrag;
  if (!drag || drag.pointerId !== e.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.active) {
    if (Math.abs(drag.y - drag.startY) < 4) return;
    drag.active = true;
    drag.row.classList.add("dragging");
    drag.frame = requestAnimationFrame(scrollTasks);
  }
  markTaskTarget(drag);
});
document.addEventListener(
  "pointerup",
  guard(async (e) => {
    const drag = taskDrag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.active) {
      drag.x = e.clientX;
      drag.y = e.clientY;
      markTaskTarget(drag);
    }
    stopTaskDrag();
    if (drag.active) await moveTask(drag, drag.to);
  }),
);
document.addEventListener("lostpointercapture", (e) => {
  if (taskDrag?.pointerId === e.pointerId) stopTaskDrag();
});
window.addEventListener("blur", stopTaskDrag);
function taskList(s) {
  const tasks = state.tasks.filter((t) =>
    s ? t.sessionId === s.id : taskMatches(t),
  );
  return `${taskComposer(s)}${!s && !tasks.length ? '<p class="empty">該当するタスクがありません</p>' : ""}${tasks
    .map(
      (t) =>
        `<div class="line task" data-task-id="${esc(t.id)}"><button type="button" class="taskGrip" id="grip-${esc(t.id)}" aria-label="タスクを並べ替え" title="ドラッグまたは上下キーで並べ替え" ${tasks.length < 2 ? "disabled" : ""}>${icon("grip-vertical")}</button><select aria-label="タスクの状態" data-progress="${t.id}">${taskStates
          .map(
            ([v, l]) =>
              `<option value="${v}" ${v === t.status ? "selected" : ""}>${l}</option>`,
          )
          .join(
            "",
          )}</select><div class="${t.status === "done" ? "done" : ""}"><span class="taskTitle">${esc(t.title)}</span><small>${t.projectId ? projectLabel(t.projectId) : "未所属"}${s && s.projectId !== t.projectId ? " · 所属が異なります" : ""}</small></div>${titleCopyButton(t.title)}${!s ? taskRelation(t) : ""}${btn("editTask", "編集", s ? "" : "pencil", "", t.id)}${btn("deleteTask", "削除", "", "danger", t.id)}</div>`,
    )
    .join("")}`;
}
let promptResult = null;
let promptTimer;
function promptAllowed(s) {
  return (
    s &&
    s.kind === "normal" &&
    s.namespace === s.provider &&
    state.discoveryRoot?.mode === "registered" &&
    state.projects.some((p) => p.id === s.sourceProjectId) &&
    !state.discoveryRoot.paused.includes(s.sourceProjectId)
  );
}
function promptKey(s) {
  return JSON.stringify([s.id, s.lastObservedAt, s.sourceUpdatedAt, s.status]);
}
function updatePrompt(s, force = false) {
  if (!promptAllowed(s) || view === "settings" || view === "tasks") {
    promptResult = null;
    clearTimeout(promptTimer);
    return;
  }
  const key = promptKey(s);
  if (!force && promptResult?.key === key) return;
  clearTimeout(promptTimer);
  const result = { key, loading: true, text: null };
  promptResult = result;
  // Arrow-key navigation should not launch a process for every skipped row.
  promptTimer = setTimeout(
    async () => {
      let text;
      try {
        text = await call("lastPrompt", { id: s.id });
      } catch {
        text = null;
      }
      if (
        result !== promptResult ||
        selected !== s.id ||
        !promptAllowed(find(s.id))
      )
        return;
      result.loading = false;
      result.text = text;
      const section = $("#lastPrompt");
      if (section) section.outerHTML = promptSection(s);
    },
    force ? 0 : 180,
  );
}
function promptSection(s) {
  if (!promptAllowed(s)) return "";
  const { loading, text } = promptResult;
  let body = '<p class="promptEmpty">履歴がないか、現在取得できません。</p>';
  if (loading) body = '<p role="status">読み込み中…</p>';
  else if (text) {
    const preview = text.trimStart().split("\n", 1)[0].slice(0, 160);
    const full = `<div class="promptBody">${esc(text)}</div>`;
    body =
      preview === text
        ? full
        : `<details id="lastPromptText"><summary class="promptPreview"><span>${esc(preview)}…</span></summary>${full}</details>`;
  }
  return `<section id="lastPrompt"><hr><div class="line wrap"><h3>最後のプロンプト</h3><span class="spacer"></span>${btn("reloadPrompt", "再読み込み", "", "subtle")}</div>${body}</section>`;
}
function panel(s) {
  if (!s)
    return '<article class="empty">セッションを選択してください</article>';
  const d = drafts.get(s.id) || s.notes;
  return `<article class="scroll"><div class="line top wrap">${btn("back", "一覧", "arrow-left", "back")}${badge(s)}${s.unread ? btn("markRead", "既読にする", "mail-open", "subtle") : ""}<span class="spacer"></span>${s.namespace === s.provider ? desktopOpenButton(s, true) + btn("open", "CLIで開く", "square-terminal") : ""}</div>
 <div class="detailTitle"><h1 id="sessionHeading" tabindex="-1">${esc(label(s))}</h1>${titleCopyButton(label(s))}</div><p>${ai(s.provider)}　·　${s.lastObservedAt ? "最終観測　" + when(s.lastObservedAt) : "履歴の更新　" + when(s.sourceUpdatedAt)}</p>
 <p>作業フォルダ　${esc(s.folder)}</p>
 ${s.kind === "subagent" ? `<p>サブエージェント${s.parentSessionId && find(s.parentSessionId) ? " · " + btn("related", "親の会話を開く", "", "link", s.parentSessionId) : " · 親の記録なし"}</p>` : s.kind === "exec" ? "<p>コマンド実行</p>" : ""}
 <details id="rename"><summary>${!s.displayName && !s.title ? "タイトル取得待ち · " : ""}表示名を編集</summary><p>取得名　${esc(s.title || "未命名")}<br>${esc(s.nativeId)}${s.archived ? " · アーカイブ済み" : ""}</p><div class="line"><input id="name" placeholder="空欄で取得名に戻す" value="${esc(s.displayName)}">${btn("rename", "反映")}</div></details>
 <div class="line assignment">所属<select id="project">${options(s.projectId)}</select><small>${s.assignmentMode === "manual" ? "手動" : "自動"}</small><span class="spacer"></span>${s.attention ? btn("review", "確認済みにする", "check", "accent", s.resultRevision) : ""}</div>
 ${promptSection(s)}<hr><form><label>自由メモ<textarea id="free" placeholder="気づいたことや判断の理由">\n${esc(d.free)}</textarea></label>
 <div class="line"><small>${drafts.has(s.id) ? "未保存" : s.noteRevision ? "保存済み · 第" + s.noteRevision + "版" : "この Mac にのみ保存"}</small><span class="spacer"></span>${btn("save", "自由メモを保存", "check", "primary")}</div></form><hr>${noteEditor(s)}
 <hr><div class="taskHeading"><h3>関連タスク</h3>${btn("linkTasks", "既存タスクを紐づける", "plus", "link")}</div>${taskList(s)}</article>`;
}
let step = 1;
const providers = ["codex", "claude"];
const statuses = {
  missing: [
    "初期設定が必要です",
    "登録したフォルダの作業を自動で受け取るため、連携を設定してください。",
  ],
  uninstalled: [
    "見つかりません",
    "この Mac にアプリをインストールしてから、もう一度確認してください。",
  ],
  invalid: [
    "設定を読み取れません",
    "設定の形式やアクセス権を確認してください。元のファイルは変更していません。",
  ],
  conflict: [
    "設定が重複しています",
    "以前の連携や個別の設定を確認してください。二重に記録しないよう、追加を止めています。",
  ],
  untrusted: [
    "Codex で許可してください",
    "Codex の「設定 → Hooks」で AI Work Hub Local.app と codex --registered を含む4件を確認し、信頼してください。戻ると再確認します。",
  ],
  disabled: [
    "連携が無効です",
    "AI 側の設定で AI Work Hub Local の通知を有効にしてください。",
  ],
  unknown: [
    "状態を確認できません",
    "アプリの起動とフォルダへのアクセスを確認し、再度お試しください。",
  ],
  broken: [
    "収集設定を読み取れません",
    "保存先の discovery.json をバックアップから復元して再起動してください。",
  ],
  paused: ["収集を停止中", "プロジェクト管理から収集を再開できます。"],
  legacy: [
    "個別設定を確認してください",
    "以前の連携設定が残っています。共通設定への切り替え手順を確認してください。",
  ],
  checking: ["確認しています…", ""],
};
function activeProjects() {
  return state.projects.filter(
    (f) => !state.discoveryRoot?.paused.includes(f.id),
  );
}
function health(p) {
  const active = activeProjects(),
    data = state.setup.results[p] || { status: "checking" };
  const records = state.connections.filter(
    (c) => c.provider === p && active.some((f) => f.path === c.path),
  );
  const latest = records
    .map((c) => c.lastHookAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const error = records.some((c) => c.error);
  const ready = data.status === "ready";
  const [title, hint] = ready
    ? error
      ? [
          "一覧の更新を確認してください",
          "フォルダへのアクセスを確認し、詳細設定から一覧を照合してください。",
        ]
      : latest
        ? [
            "受信済み",
            (p === "codex" ? "信頼済み 4 / 4　·　" : "") +
              "最終受信　" +
              when(latest),
          ]
        : [
            "設定済み · 初回受信待ち",
            "登録先で新しいセッションを始めると、ここに最終受信日時が表示されます。" +
              (p === "claude"
                ? " 初回はフォルダを信頼するか確認されることがあります。"
                : ""),
          ]
    : statuses[data.status] || statuses.unknown;
  return {
    ...data,
    title,
    hint,
    latest,
    ready,
    alert:
      error ||
      (!ready &&
        !["uninstalled", "paused", "checking"].includes(data.status) &&
        !(
          data.status === "missing" &&
          state.setup.deferred.includes(p) &&
          !data.count &&
          !latest
        )),
  };
}
function connection(p) {
  const h = health(p),
    id = h.status;
  let action = "";
  if (id === "missing" && state.packaged)
    action = btn("install", "連携を設定", "link", "primary", p);
  if (p === "codex" && ["untrusted", "disabled"].includes(id))
    action = btn("openCodex", "Codex を開く", "external-link", "primary");
  if (["invalid", "conflict"].includes(id) && !h.issues?.length)
    action = btn("showConfig", "設定ファイルを表示", "folder-open", "", p);
  const rows = state.projects
    .map((f) => {
      const c = state.connections.find(
          (x) => x.provider === p && x.path === f.path,
        ),
        issue = h.issues?.find((x) => x.id === f.id);
      return `<div class="checkrow"><b>${esc(f.name)}</b><span>${state.discoveryRoot?.paused.includes(f.id) ? "停止中" : issue ? esc(statuses[issue.status]?.[0] || "要確認") : c?.error ? "照合エラー" : c?.lastHookAt ? "受信 " + when(c.lastHookAt) : "未受信"} · ${c?.lastSuccessAt ? "一覧取得済み " + when(c.lastSuccessAt) : "一覧未取得"}</span></div>`;
    })
    .join("");
  return `<section class="card provider" data-provider="${p}" data-status="${id}"><div class="line wrap"><strong>${ai(p)}</strong><span class="pill ${h.alert ? "warn" : h.ready ? "ok" : ""}">${esc(h.title)}</span></div>
 ${h.hint ? `<p>${esc(h.hint)}</p>` : ""}
 ${h.issues?.length && ["conflict", "invalid", "disabled"].includes(id) ? `<p>対象　${h.issues.map((x) => esc(project(x.id))).join("、")}</p>` : ""}
 ${action}<details id="info-${p}"><summary>詳細を表示</summary>
 <p>共通 Hook　${h.count ?? "—"} / 4${p === "codex" && Number.isInteger(h.trusted) ? "　信頼済み " + h.trusted + " / 4" : ""}</p>
 ${rows}</details></section>`;
}
function skillPanel() {
  return `<section class="card skillPanel"><h3>AI Work Hub 連携スキル</h3>
 <p>使う AI に追加すると、会話から「このプロジェクトを登録」「連携を確認」と依頼できます。</p>
 ${providers.map((p) => `<div class="line wrap"><b>${ai(p)}</b><code>${p === "codex" ? "$" : "/"}ai-work-hub</code><span class="spacer"></span>${state.skills[p] === "ready" ? '<span class="pill ok">追加済み</span>' : state.skills[p] === "conflict" ? "同名の設定を確認してください" : btn("installSkill", "スキルを追加", "plus", "accent", p)}</div>`).join("")}
 <label><input type="checkbox" id="invitesEnabled" ${state.invitesEnabled ? "checked" : ""}/> セッション開始時に未登録のプロジェクトを案内する</label>
 <small>ホームフォルダそのもの、一時フォルダ、停止中・非表示の場所は対象外です。非表示は「未登録プロジェクトを検索」で解除できます。</small></section>`;
}
function invitePanel() {
  const box = $("#invite"),
    row = state.invite;
  box.hidden = !row;
  box.innerHTML = row
    ? `<div class="inviteTitle"><strong>${ai(row.provider)} の作業場所を Hub に登録しますか？${row.count > 1 ? "（残り" + row.count + "件）" : ""}</strong><span>${esc(row.root)}</span><small>このフォルダと配下の過去のセッションも取得します。会話本文は保存しません。</small></div>
 <div class="line wrap">${btn("hideInvite", "今後表示しない", "", "", row.id)}${btn("skipInvite", "今回はスキップ", "", "", row.id)}${btn("registerInvite", "登録する", "folder-plus", "primary", row.id)}</div>`
    : "";
}
function integrations() {
  return `<div class="line wrap"><h3>AI との連携</h3><span class="spacer"></span>${state.setup.busy ? "確認中…" : btn("diagnose", "もう一度確認", "refresh-cw")}</div>
 ${providers.map(connection).join("")}
 <small>最終確認　${when(state.setup.checkedAt)}　·　登録先での受信は自動で反映されます。</small>${skillPanel()}`;
}
let historyDays = 0;
function historySummary() {
  if (state.historyBusy) return "過去のセッションを取得中…";
  const r = state.historyStatus;
  if (!r) return "";
  const scope = !r.ids
    ? "全プロジェクト"
    : r.ids.length === 1
      ? project(r.ids[0])
      : r.ids.length + "プロジェクト";
  const prefix =
    esc(scope) + " · " + (r.days ? "過去" + r.days + "日" : "全期間") + "　";
  if (r.error)
    return (
      prefix + "取得できませんでした。登録先を確認して再試行してください。"
    );
  return (
    prefix +
    "新規 " +
    r.imported +
    "件（Codex " +
    r.codex +
    "件、Claude Code " +
    r.claude +
    "件）" +
    (r.failed.length
      ? "　" +
        r.failed.map(ai).join("・") +
        " の取得に失敗しました。再試行してください。"
      : "")
  );
}
function historyButton(id = "") {
  return (
    '<button data-action="backfill" data-id="' +
    esc(id) +
    '" ' +
    (state.historyBusy ? "disabled" : "") +
    ">" +
    (id ? "履歴を取得" : "全プロジェクトの履歴を取得") +
    "</button>"
  );
}
function folders() {
  const registered = state.discoveryRoot?.mode === "registered";
  return `<section class="card folders"><div class="line wrap"><h3>プロジェクト管理</h3><span class="spacer"></span>${btn("findProjects", "未登録プロジェクトを検索", "search", "accent")}${btn("folder", "フォルダを選択", "folder-plus", "primary")}</div>
 <p>1フォルダが1プロジェクトです。⌘ キーで複数選択できます。配下の作業は最も近い登録先に入ります。新規登録時は過去のセッションも取得します。会話本文は保存しません。</p>
 ${registered && activeProjects().length ? `<div class="line wrap"><label>取得期間 <select id="backfillDays">${[0, 7, 30, 90].map((d) => `<option value="${d}" ${d === historyDays ? "selected" : ""}>${d ? "過去" + d + "日" : "全期間"}</option>`).join("")}</select></label>${historyButton()}</div><small>収集中のプロジェクトに未取得の履歴を追加し、未取得のタイトルを補います。既存のメモや所属は変わりません。</small>` : ""}
 <p role="status" id="historyStatus">${historySummary()}</p>
 ${state.projects.map((p) => `<div class="projectrow"><div><b>${projectDot(p.id)}${esc(p.name)}</b><small>${esc(p.path)}</small></div>${colorPicker(p)}${registered && !state.discoveryRoot.paused.includes(p.id) ? historyButton(p.id) : ""}${state.discoveryRoot ? btn("toggleProject", state.discoveryRoot.paused.includes(p.id) ? "収集を再開" : "収集を停止", "", "", p.id) : ""}${btn("unlinkProject", "連携解除", "", "danger", p.id)}</div>`).join("")}</section>`;
}
function wizard() {
  const done = providers.filter((p) => health(p).ready);
  const next = btn("step", "次へ", "arrow-right", "primary", step + 1);
  const back = btn("step", "戻る", "arrow-left", "", step - 1);
  return `<div class="wizard"><h1>初回設定</h1><div class="steps">${["登録", "連携", "確認"].map((s, i) => `<span class="${i + 1 === step ? "now" : ""}">${i + 1}　${s}</span>`).join("")}</div>
 ${
   step === 1
     ? `<h2>どのプロジェクトを管理しますか？</h2><p>選んだフォルダの作業情報をこの Mac に保存します。会話本文は保存しません。</p>${folders()}${activeProjects().length ? next : ""}`
     : step === 2
       ? `<h2>使う AI を設定しましょう</h2><p>使わない AI の設定は後からでも行えます。</p>${integrations()}<div class="line end">${back}${state.setup.busy ? "" : done.length ? next : btn("step", "連携を後で設定", "", "", 3)}</div>`
       : `<h2>${done.length ? "プロジェクトの準備ができました" : "プロジェクトを登録しました"}</h2><p>登録したプロジェクト　${state.projects.length}件</p>
 ${providers.map((p) => `<div class="checkrow"><b>${ai(p)}</b><span>${esc(health(p).title)}</span></div>`).join("")}
 <p>${done.length ? "設定した AI で登録先の作業を始めてください。" : "「連携状況」で AI の設定を完了すると、自動収集が始まります。"}</p><div class="line end">${back}${btn("finish", "利用を開始する", "check", "primary")}</div>`
 }
 </div>`;
}
function settings() {
  const setup = state.setup.pending;
  return `<article class="wide scroll"><div class="content">${setup ? wizard() : `<h1>連携状況</h1>${integrations()}${folders()}`}
 <details id="storage" class="card"><summary>起動・保存設定</summary><p>${esc(state.dir)}</p><div class="line wrap">${btn("reveal", "Finder で表示")}${btn("backup", "バックアップ")}${btn("restore", "復元")}</div>${state.packaged ? `<p><label><input id="login" type="checkbox" ${state.login ? "checked" : ""}> ログイン時に開く</label></p>` : ""}</details>
 <details id="advanced" class="card"><summary>詳細設定・トラブルシューティング</summary>
 <p>受信できないときは、登録したフォルダで新しい会話を開始し、収集が停止中でないか確認してください。Claude Code ではフォルダの信頼、Codex では「設定 → Hooks」を確認します。</p>
 <p>設定が重複した場合は、旧版とプロジェクト別の連携を確認し、同じ通知を送る設定を一つにします。既存設定の退避先は保存先の config-backups フォルダです。</p>
 <div class="line wrap">${btn("scan", state.scanning ? "照合中…" : "一覧を照合", "refresh-cw")}${btn("check", "設定の重複を確認", "check-check")}</div>
 ${reports.map((r) => `<p>${esc(r.name)} · ${ai(r.provider)}　旧 ${r.legacy}件 ／ ローカル ${r.local}件 ／ 重複 ${r.duplicates.length}件 ${r.invalid ? "設定を読み取れません" : ""}</p>`).join("")}
 <p>セッションを特定できない通知　${state.unresolved}件</p></details></div></article>`;
}
function render() {
  if (taskDrag) {
    taskDrag.redraw = true;
    return;
  }
  if (
    sessionMenu.open &&
    find(unreadItem.dataset.id)?.unread !== unreadItem.disabled
  )
    sessionMenu.close();
  const main = $("main"),
    focus = document.activeElement,
    old = focus.id,
    pos = focus.selectionStart,
    end = focus.selectionEnd;
  const kept = [...document.querySelectorAll("details[open]")].map((x) => x.id);
  const sc = [...document.querySelectorAll(".scroll")].map((x) => x.scrollTop);
  const values = ["name", "newTask", "batch"].map((id) => [
    id,
    $("#" + id)?.value,
  ]);
  const items = rows();
  if (!items.some((s) => s.id === selected)) selected = items[0]?.id;
  const renderKey = view === "settings" ? view + step : view + selected;
  const same = main.dataset.key === renderKey;
  main.dataset.key = renderKey;
  if (completedDialog.open) drawCompleted();
  runningSummary();
  invitePanel();
  const warning = providers.find((p) => health(p).alert);
  const banner = $("#warning");
  banner.hidden = !warning || view === "settings";
  banner.innerHTML = banner.hidden
    ? ""
    : esc(ai(warning)) +
      " の連携に確認が必要です。" +
      btn("diagnosticHelp", "確認する");
  document.body.classList.toggle("warning", !banner.hidden);
  main.classList.toggle("detail", detail && !!selected);
  updatePrompt(find(selected));
  main.innerHTML =
    sidebar() +
    (view === "settings"
      ? settings()
      : view === "tasks"
        ? `<article class="wide scroll"><div class="content taskContent"><h1>タスク</h1>${taskList()}</div></article>`
        : list(items) + panel(find(selected)));
  paintDots(main);
  if (same) {
    for (const id of kept) if ($("#" + id)) $("#" + id).open = true;
    for (const [id, val] of values)
      if (val !== undefined && $("#" + id)) $("#" + id).value = val;
  }
  document.querySelectorAll(".scroll").forEach((x, i) => {
    if (same || i === 0) x.scrollTop = sc[i] || 0;
  });
  const target = old
    ? document.getElementById(old)
    : focus.matches(
          '.task button[data-action="editTask"], .task button[data-action="deleteTask"]',
        )
      ? $(
          `.task button[data-action="${focus.dataset.action}"][data-id="${CSS.escape(focus.dataset.id)}"]`,
        )
      : focus.matches(
            'button[data-action="unlinkProject"], .folders button[data-action="folder"]',
          )
        ? $(
            `.folders button[data-action="${focus.dataset.action}"][data-id="${CSS.escape(focus.dataset.id)}"]`,
          )
        : null;
  if (target && (same || old === "query")) {
    target.focus({ preventScroll: true });
    if (pos != null) target.setSelectionRange(pos, end);
  }
}
async function markRead(s, statusRevision = s?.statusRevision) {
  if (!s?.unread) return;
  await call("markRead", { id: s.id, statusRevision });
  await refresh();
}
async function markUnread(id) {
  await call("markUnread", { id });
  await refresh();
}
// Opening immediately replaces the row and hides the entire list at narrow widths.
let pendingClick;
function cancelSessionClick() {
  clearTimeout(pendingClick?.timer);
  pendingClick = undefined;
}
function openSessionRow(row) {
  if (!row || !rows().some((s) => s.id === row.id)) return;
  selected = row.id;
  detail = true;
  render();
  return markRead(row);
}
document.addEventListener("keydown", cancelSessionClick);
document.addEventListener("contextmenu", cancelSessionClick);
window.addEventListener("blur", cancelSessionClick);
function navigate(next, id, selection = "") {
  cancelSessionClick();
  if (next === "tasks" && state.projects.some((p) => p.id === view)) {
    taskFilters.status = "";
    taskFilters.project = view;
    taskFilters.session = "";
    setNewTaskProject();
  }
  view = next;
  selected = id;
  detail = !!id;
  query = "";
  filter = selection;
  if (id) {
    const seen = new Set();
    let target = find(id);
    if (target?.kind === "exec") {
      showExec = true;
      try {
        localStorage.setItem("awh-show-exec", "true");
      } catch {}
    }
    while (target?.parentSessionId && !seen.has(target.id)) {
      seen.add(target.id);
      expandedChildren.add(target.parentSessionId);
      target = find(target.parentSessionId);
    }
  }
  marks.clear();
  $("main").classList.remove("menu");
  render();
}
async function move(ids, projectId, expectedRevisions) {
  const result = await call("move", {
    ids,
    projectId: projectId || null,
    expectedRevisions,
  });
  marks.clear();
  undo = result.operationId;
  await refresh();
  message("所属を変更しました。⌘ Z で元に戻す");
}
const sessionMenu = $("#sessionMenu");
const unreadItem = $("#sessionMenu button");
document.addEventListener("contextmenu", (e) => {
  if (sessionMenu.open) {
    e.preventDefault();
    sessionMenu.close();
    return;
  }
  const row = e.target.closest(".list .row, .memoGroup .session");
  if (!row) return;
  const button = row.matches(".session") ? row : row.querySelector(".session");
  const target = find(button.dataset.id);
  if (!target) return;
  e.preventDefault();
  unreadItem.dataset.id = target.id;
  unreadItem.disabled = target.unread;
  sessionMenu.showModal();
  const { width, height } = sessionMenu.getBoundingClientRect();
  sessionMenu.style.left =
    Math.max(4, Math.min(e.clientX, innerWidth - width - 4)) + "px";
  sessionMenu.style.top =
    Math.max(4, Math.min(e.clientY, innerHeight - height - 4)) + "px";
});
sessionMenu.addEventListener("click", (e) => {
  if (e.target === sessionMenu) sessionMenu.close();
});
window.addEventListener("blur", () => sessionMenu.close());
window.addEventListener("resize", () => sessionMenu.close());
document.addEventListener("submit", (e) => e.preventDefault());
$("#menu").innerHTML = icon("panel-left");
document.addEventListener(
  "click",
  guard(async (e) => {
    const previousId = pendingClick?.id;
    cancelSessionClick();
    const b = e.target.closest("button");
    if (!b) return;
    e.preventDefault();
    const { action, id } = b.dataset,
      s = find(selected);
    if (b.id === "menu") return $("main").classList.toggle("menu");
    switch (action) {
      case "reloadPrompt":
        updatePrompt(s, true);
        render();
        return;
      case "addNext":
        return openMemo(action, find(id || selected), undefined, !id);
      case "editNext":
      case "deleteNext":
        return openMemo(
          action,
          find(b.closest(".memoEntry").dataset.owner),
          id,
        );
      case "cancelMemo":
        if (!savingMemo) memoDialog.close();
        return;
      case "confirmMemo":
        return submitMemo();
      case "copyNext": {
        const completed = !!b.closest("#completed");
        let result = "次回メモをコピーしました";
        try {
          await call(action, {
            id: b.closest(".memoEntry")?.dataset.owner,
            itemId: id,
            completed,
          });
        } catch {
          result = "コピーできませんでした";
        }
        if (completed) $("#copyStatus").textContent = result;
        else message(result, result.includes("できません"));
        return;
      }
      case "showCompleted":
        $("#copyStatus").textContent = "";
        completedScope = id;
        $("#completedError").textContent = "";
        drawCompleted();
        completedDialog.showModal();
        $("#completedItems").scrollTop = 0;
        return;
      case "closeCompleted":
        return completedDialog.close();
      case "reopenNext": {
        const item = state.completedNext.find((x) => x.id === id);
        if (item)
          return changeNext(find(item.sessionId), "reopenNext", { itemId: id });
        return;
      }
      case "installSkill":
        await call("installSkill", { provider: id });

        break;
      case "registerInvite":
      case "skipInvite":
      case "hideInvite": {
        const choice = {
          registerInvite: "register",
          skipInvite: "skip",
          hideInvite: "hide",
        }[action];
        await call("decideInvite", { id, choice });
        if (choice === "register")
          message("登録しました。履歴の取得結果は「連携状況」で確認できます。");
        break;
      }
      case "findProjects":
        return openFinder();
      case "step":
        step = Number(id);
        return render();
      case "diagnose":
        await call("diagnose");
        break;
      case "install":
        try {
          await call(action, { provider: id });
        } catch {
          message(
            "追加できませんでした。設定やアクセス権を確認し、もう一度診断してください。",
            true,
          );
        }
        break;
      case "finish":
        await call("finish");
        step = 1;
        await refresh();
        return navigate("review");
      case "openCodex":
      case "showConfig":
        await call(action, { provider: id });
        return;
      case "diagnosticHelp":
        if (state.setup.pending) step = 2;
        if (!state.setup.busy) void guard(() => call("diagnose"))();
        return navigate("settings");
      case "runningAI":
        return navigate("all", undefined, "running-" + id);
      case "nav":
        if (id === "settings" && !state.setup.busy)
          void guard(() => call("diagnose"))();
        return navigate(id);
      case "all":
        return navigate("all");
      case "back":
        detail = false;
        return render();
      case "toggleChildren":
        if (expandedChildren.has(id)) expandedChildren.delete(id);
        else expandedChildren.add(id);
        if (!expandedChildren.has(id)) {
          const seen = new Set();
          let current = find(selected);
          while (current?.parentSessionId && !seen.has(current.id)) {
            seen.add(current.id);
            if (current.parentSessionId === id) {
              selected = id;
              break;
            }
            current = find(current.parentSessionId);
          }
        }
        return render();
      case "session": {
        const row = find(id);
        if (!e.detail) return openSessionRow(row);
        if (previousId === id) return markUnread(id);
        pendingClick = {
          id,
          timer: setTimeout(
            guard(() => {
              pendingClick = undefined;
              return openSessionRow(row);
            }),
            350,
          ),
        };
        return;
      }
      case "related":
        navigate("all", id);
        if (selected === id) return markRead(find(id));
        return;
      case "markRead":
        return markRead(s);
      case "markUnread":
        sessionMenu.close();
        return markUnread(id);
      case "clear":
        marks.clear();
        return render();
      case "batch":
        return move(
          [...marks.keys()],
          $("#batch").value,
          Object.fromEntries(marks),
        );
      case "save": {
        const draft = drafts.get(s.id) || {
          free: s.notes.free,
          expectedRevision: s.noteRevision,
        };
        await call("note", {
          id: s.id,
          ...draft,
          mutationId: crypto.randomUUID(),
        });
        drafts.delete(s.id);

        message("メモを保存しました");
        break;
      }
      case "rename":
        await call("renameSession", {
          id: s.id,
          displayName: $("#name").value,
        });
        break;
      case "review":
        await markRead(s);
        await call("review", { id: s.id, resultRevision: Number(id) });
        detail = false;
        message("結果を確認済みにしました");
        break;
      case "linkTasks":
        return openLinkTasks(s);
      case "closeLinkTasks":
      case "cancelLinkTasks":
        if (!linking) linkDialog.close();
        return;
      case "confirmLinkTasks":
        return confirmLinkTasks();
      case "attachTask":
      case "editTask":
        return openTaskEditor(
          state.tasks.find((t) => t.id === id),
          action === "attachTask",
        );
      case "closeEditTask":
      case "cancelEditTask":
        if (!savingTask) closeTaskEditor();
        return;
      case "saveTask":
        return saveTask();
      case "deleteTask": {
        const task = state.tasks.find((t) => t.id === id);
        pendingTaskDelete = { id, expectedRevision: task.revision };
        $("#taskPreview").textContent = task.title;
        taskDeleteDialog.showModal();
        return;
      }
      case "cancelDeleteTask":
        return taskDeleteDialog.close();
      case "confirmDeleteTask": {
        if (!taskDeleteDialog.open) return;
        const target = pendingTaskDelete;
        pendingTaskDelete = null;
        taskDeleteDialog.close();
        try {
          await call("deleteTask", target);
        } finally {
          await refresh();
          $("#newTask")?.focus();
        }
        return;
      }
      case "addTask": {
        const title = $("#newTask").value.trim();
        if (!title) return $("#newTask").focus();
        const input = $("#newTask");
        const projectId =
          view === "tasks" ? newTaskTarget.project || null : s.projectId;
        const sessionId =
          view === "tasks" ? newTaskTarget.session || null : s.id;
        await call("task", { title, projectId, sessionId });
        if (input.value.trim() === title) input.value = "";
        if (
          view === "tasks" &&
          !taskMatches({ projectId, sessionId, status: "todo" })
        )
          message(
            "タスクを追加しました。現在の絞り込み条件では表示されません。",
          );
        break;
      }
      case "open":
        await call("open", { id: s.id });
        return;
      case "check":
        reports = await call("check");
        return render();
      case "backup":
        await call(action);
        return message("backups フォルダに保存しました");
      case "restore":
        if (await call(action)) {
          drafts.clear();
          marks.clear();
          undo = null;
          message("復元しました");
        }
        break;
      case "backfill":
        await call(action, { id: id || null, days: historyDays });
        break;
      case "unlinkProject": {
        const result = await call(action, { id });
        if (!result.unlinked) {
          $(
            `[data-action="unlinkProject"][data-id="${CSS.escape(id)}"]`,
          )?.focus();
          return;
        }
        reports = [];
        undo = null;
        projectColors.delete(id);
        try {
          localStorage.removeItem(colorKey(id));
        } catch {}
        await refresh();
        for (const items of [drafts, marks, expandedChildren])
          for (const key of items.keys()) if (!find(key)) items.delete(key);
        $('.folders [data-action="folder"]')?.focus();
        return message("連携を解除し、アプリ内のデータを削除しました");
      }
      case "toggleProject":
        await call(action, { id });
        break;
      case "folder":
        reports = [];
        if (await call(action)) {
          if (state.setup.pending) step = 1;
          navigate("settings");
        }
        break;
      case "reveal":
      case "scan":
        await call(action);
        break;
      default:
        return;
    }
    await refresh();
  }),
);
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "taskSessionSearch") return drawTaskSessions();
  if (el.id === "linkTaskSearch") return drawLinkTasks();
  if (el.id === "query") {
    query = el.value;
    render();
  }
  if (el.id === "free") {
    drafts.set(selected, {
      free: $("#free").value,

      expectedRevision:
        drafts.get(selected)?.expectedRevision ?? find(selected).noteRevision,
    });
    $("form .line small").textContent = "未保存";
  }
});
document.addEventListener(
  "change",
  guard(async (e) => {
    const el = e.target,
      { mark } = el.dataset;
    if (changeTaskSelection(el)) return;
    if (taskEditDialog.open) return changeTaskEditor(el);
    if (el.matches("#linkTaskOptions input")) {
      if (el.checked) linkTarget.checked.add(el.value);
      else linkTarget.checked.delete(el.value);
      return updateLinkButton();
    }
    if (el.dataset.complete !== undefined) {
      return changeNext(find(el.dataset.session), "completeNext", {
        itemId: el.dataset.complete,
        expectedRevision: Number(el.dataset.revision),
      });
    }
    if (el.dataset.projectColor) {
      const id = el.dataset.projectColor;
      if (el.value === "custom") {
        el.value = projectColors.get(id);
        return editColor(id);
      }
      saveColor(id, el.value);
      return render();
    }
    if (el.id === "showPendingCodex") {
      showPendingCodex = el.checked;
      marks.clear();
      return refresh();
    }
    if (el.id === "showExec") {
      showExec = el.checked;
      try {
        localStorage.setItem("awh-show-exec", String(showExec));
      } catch {}
      return render();
    }
    if (el.id === "backfillDays") historyDays = Number(el.value);
    if (mark) {
      el.checked
        ? marks.set(mark, find(mark).assignmentRevision)
        : marks.delete(mark);
      render();
    }
    if (el.dataset.progress) {
      const t = state.tasks.find((t) => t.id === el.dataset.progress);
      await call("task", {
        id: t.id,
        status: el.value,
        expectedRevision: t.revision,
      });
      await refresh();
    }

    if (el.id === "filter") {
      filter = el.value;
      render();
    }
    if (el.id === "project")
      await move([selected], el.value, {
        [selected]: find(selected).assignmentRevision,
      });
    if (el.id === "invitesEnabled") {
      await call("toggleInvites", { enabled: el.checked });
      await refresh();
    }
    if (el.id === "login") {
      await call("login", { enabled: el.checked });
      await refresh();
    }
  }),
);
document.addEventListener(
  "keydown",
  guard(async (e) => {
    if (taskDrag) {
      if (e.key === "Escape") stopTaskDrag();
      e.preventDefault();
      return;
    }
    if (
      e.target.matches(".taskGrip") &&
      ["ArrowUp", "ArrowDown"].includes(e.key)
    ) {
      e.preventDefault();
      const order = taskOrder(e.target);
      return moveTask(order, order.from + (e.key === "ArrowDown" ? 1 : -1));
    }
    if (sessionMenu.open || taskDeleteDialog.open || linkDialog.open) return;
    if (taskEditDialog.open) {
      if (e.metaKey && ["Enter", "s"].includes(e.key) && !e.isComposing) {
        e.preventDefault();
        if (!e.repeat) await saveTask();
      }
      return;
    }
    if (colorDialog.open) {
      if (
        e.key === "Enter" &&
        (e.target === hexInput || channels.includes(e.target))
      ) {
        e.preventDefault();
        $("#colorSave").click();
      }
      return;
    }
    if (memoDialog.open) {
      if (e.metaKey && ["s", "Enter"].includes(e.key)) {
        e.preventDefault();
        if (memoEdit.action !== "deleteNext") await submitMemo();
      }
      return;
    }
    if ($("#finder").open || completedDialog.open) return;
    if (e.metaKey && e.key === "s") {
      e.preventDefault();
      $("[data-action=save]")?.click();
    }
    if (e.metaKey && ["f", "k"].includes(e.key)) {
      e.preventDefault();
      detail = false;
      render();
      $("#query")?.focus();
    }
    if (
      e.key === "Enter" &&
      e.target === document.body &&
      $(".current button")
    ) {
      $(".current button").click();
      return;
    }
    if (e.key === "Escape") {
      detail = false;
      $("main").classList.remove("menu");
      render();
    }
    if (
      e.key === "Enter" &&
      e.metaKey &&
      e.target.id === "newTask" &&
      !e.isComposing
    ) {
      e.preventDefault();
      if (!e.repeat) $("[data-action=addTask]").click();
      return;
    }
    if (e.key === "Enter" && e.target.id === "name")
      $("[data-action=rename]").click();
    if (e.target.matches("input,textarea,select")) return;
    if (e.metaKey && e.key === "z" && undo) {
      await call("undoMove", { operationId: undo });
      undo = null;
      await refresh();
      message("所属を元に戻しました");
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key) && $(".session")) {
      e.preventDefault();
      const items = rows(),
        index = items.findIndex((s) => s.id === selected);
      selected =
        items[index + (e.key === "ArrowDown" ? 1 : -1)]?.id || selected;
      render();
      $(".current button")?.focus();
    }
  }),
);
hub.onSession(
  guard(async (target) => {
    pendingSession = target;
    sessionMenu.close();
    await refresh();
  }),
);
document.addEventListener(
  "close",
  guard(async () => {
    if (pendingSession) await refresh();
  }),
  true,
);
hub.onChange(guard(refresh));
guard(refresh)();
$("#desktopPanel").addEventListener(
  "click",
  guard(() => call("desktopPanel")),
);
