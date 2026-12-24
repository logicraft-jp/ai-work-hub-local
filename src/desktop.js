"use strict";
const app = document.getElementById("app");
const error = document.getElementById("error");
const mini = location.hash === "#mini";
document.body.classList.toggle("mini", mini);
let state;
const icon = (name) =>
  '<img width="15" height="15" alt="" src="../node_modules/lucide-static/icons/' +
  name +
  '.svg">';
const dot = (item) =>
  item?.projectId
    ? '<i class="dot" data-project="' + esc(item.projectId) + '"></i>'
    : "";
function paint() {
  for (const el of document.querySelectorAll(".dot")) {
    try {
      const color = colorHex(
        localStorage.getItem(colorKey(el.dataset.project)),
      );
      if (isHex(color)) el.style.backgroundColor = color;
    } catch {}
  }
}
window.addEventListener("storage", paint);

let generation = 0;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const time = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("ja-JP", {
        ...(new Date(value).toDateString() === new Date().toDateString()
          ? {}
          : { month: "numeric", day: "numeric" }),
        hour: "2-digit",
        minute: "2-digit",
      })
    : "未観測";
const picker = () =>
  '<select aria-label="戻る作業を選ぶ"><option value="">自動で選ぶ</option>' +
  state.choices
    .map(
      (c) =>
        '<option value="' +
        esc(c.key) +
        '" ' +
        (state.pin === c.key ? "selected" : "") +
        ">" +
        esc(c.project + " · " + c.title) +
        "</option>",
    )
    .join("") +
  "</select>";
let runningOpen = false;
function runningSummary() {
  if (!state.running) {
    runningOpen = false;
    return "";
  }
  const counts = ["Codex", "Claude Code"]
    .filter((ai) => state.runningByAI[ai])
    .map((ai) => ai + " " + state.runningByAI[ai])
    .join("　");
  const items = state.rows
    .filter((r) => r.status === "running")
    .map(
      (r) =>
        '<li><div class="meta"><span>' +
        dot(r) +
        esc(r.project) +
        " · " +
        esc(r.ai) +
        "</span><time>" +
        time(r.time) +
        '</time></div><div class="workTitle" title="' +
        esc(r.title) +
        '">' +
        esc(r.title) +
        "</div>" +
        desktopOpenButton(r) +
        sessionCopyButton(r.title) +
        "</li>",
    )
    .join("");
  return (
    '<section class="summary"><button type="button" data-op="running" aria-controls="runningList" aria-expanded="' +
    runningOpen +
    '">' +
    icon("loader-circle") +
    "<strong>処理中 " +
    state.running +
    "件</strong><span>" +
    counts +
    "</span>" +
    icon("chevron-down") +
    '</button><ul id="runningList" ' +
    (runningOpen ? "" : "hidden") +
    ">" +
    items +
    "</ul></section>"
  );
}
let folded = false;
let expanded;
let requestedHeight;
function sessionCopyButton(title) {
  return title ? titleCopyButton(title, "セッションタイトルをコピー") : "";
}
function miniItem(item) {
  const pinned = state.pin === item.key;
  const label = item.source.replace("のタスク", "");
  const kind = item.status
    ? `<select class="kind" data-kind="${esc(label)}" data-key="${esc(item.key)}" data-revision="${item.revision}" aria-label="${esc(item.title)}の状態">
        <option value="todo" ${item.status === "todo" ? "selected" : ""}>未着手</option>
        <option value="doing" ${item.status === "doing" ? "selected" : ""}>進行中</option>
        <option value="done">完了</option>
      </select>`
    : `<span class="kind" data-kind="${esc(label)}">${esc(label)}</span>`;
  const title = esc(item.title);
  const workTitle = item.sessionId
    ? `<button type="button" class="sessionLink" data-op="openWorkSession" data-key="${esc(item.key)}" data-id="${esc(item.sessionId)}"
        title="${title}&#10;AI Work Hub で詳細を開く（${esc(item.sessionTitle)}）" aria-label="${title}のセッション詳細を AI Work Hub で開く">
        <span class="title">${title}</span>${icon("chevron-right")}
      </button>`
    : `<div class="title" title="${title}">${title}</div>`;
  return `<div class="miniItem">
    ${kind}
    ${workTitle}
    ${desktopOpenButton(item)}${sessionCopyButton(item.sessionTitle)}
    ${pinned ? '<span aria-label="固定中" title="固定中">' + icon("pin") + "</span>" : ""}
  </div>`;
}
function miniGroup(group, index) {
  const key = group.projectId ?? "";
  const multiple = group.items.length > 1;
  const open = multiple && expanded.has(key);
  const name = esc(group.project);
  const heading = `${dot(group)}<strong title="${name}">${name}</strong><small>${group.items.length}件</small>`;
  return `<section class="miniGroup">
    ${
      multiple
        ? `<button class="projectHead" data-op="group" data-key="${esc(key)}" aria-expanded="${open}" aria-controls="items-${index}">${heading}${icon(open ? "chevron-down" : "chevron-right")}</button>`
        : `<div class="projectHead">${heading}</div>`
    }
    ${miniItem(group.items[0])}
    <div id="items-${index}">${open ? group.items.slice(1).map(miniItem).join("") : ""}</div>
  </section>`;
}
function renderMini(control) {
  const groups = state.groups;
  if (!expanded && groups.length)
    expanded = new Set([groups[0].projectId ?? ""]);
  const scroll = app.querySelector(".miniList")?.scrollTop || 0;
  const active = document.activeElement;
  const count = groups.length + "プロジェクト · " + state.choices.length + "件";
  app.innerHTML =
    `<header>
    <strong>${icon("layers")}戻る作業</strong>
    <span class="miniCount">${count}</span>${control}
    <button data-op="fold" aria-expanded="${!folded}" aria-label="${folded ? "展開" : "折りたたむ"}">${icon(folded ? "chevron-down" : "chevron-up")}</button>
    <button data-op="hideMini" aria-label="ミニ表示を閉じる">${icon("x")}</button>
    </header>` +
    (folded
      ? ""
      : `<div class="miniList">
      ${groups.length ? groups.map(miniGroup).join("") : '<div class="empty title">戻る作業はありません</div>'}
    </div>`);
  paint();
  const list = app.querySelector(".miniList");
  if (list) list.scrollTop = scroll;
  const restore = [...app.querySelectorAll("button, select")].find(
    (el) =>
      el.tagName === active.tagName &&
      el.dataset.op === active.dataset.op &&
      el.dataset.key === active.dataset.key,
  );
  restore?.focus({ preventScroll: true });
  const height =
    app.querySelector("header").offsetHeight + (list?.scrollHeight || 0);
  if (height !== requestedHeight) {
    requestedHeight = height;
    window.desktop.call("fold", { folded, height }).catch(() => {
      requestedHeight = undefined;
      error.textContent = "ミニ表示の高さを調整できませんでした。";
    });
  }
}
// Browsing a project is local to this panel. Only explicit pins update preferences.
let selectedProject;
let selectedEmpty = false;
let showAllWork = false;
const switcher = document.getElementById("switcher");
const search = switcher.querySelector("input");
const results = switcher.querySelector(".results");
const projectKey = (g) => g.projectId ?? "";
function panelGroups() {
  const groups = [...state.groups];
  const empty = state.projectOptions.find(
    (p) => projectKey(p) === selectedProject,
  );
  if (groups.some((g) => projectKey(g) === selectedProject))
    selectedEmpty = false;
  if (empty && selectedEmpty) groups.push({ ...empty, items: [] });
  if (!groups.some((g) => projectKey(g) === selectedProject))
    selectedProject = groups.length ? projectKey(groups[0]) : undefined;
  return groups;
}
function workButton(item) {
  const pinned = state.pin === item.key;
  const action = pinned ? "固定を解除" : "次にする";
  const kind = esc(item.source.replace("のタスク", ""));
  return `<div class="copyWorkRow"><button class="miniItem" data-op="workPin" data-key="${esc(item.key)}" aria-pressed="${pinned}" title="${esc(item.title)} · ${action}" aria-label="${action}：${esc(item.title)}">
    <span class="kind" data-kind="${kind}">${kind}</span>
    <span class="title">${esc(item.title)}</span>${icon("pin")}
  </button>${desktopOpenButton(item)}${sessionCopyButton(item.sessionTitle)}</div>`;
}
function projectRow(group, multiple) {
  const key = projectKey(group);
  const open = selectedProject === key;
  const canFold = multiple && group.items.length > 2;
  const items = canFold && !showAllWork ? group.items.slice(0, 2) : group.items;
  const name = esc(group.project);
  const preview = esc(group.items[0]?.title || "戻る作業はありません");
  return `<section class="returnGroup ${open ? "selected" : ""}">
    <button data-op="project" data-key="${esc(key)}" aria-expanded="${open}">
      <span class="projectHead">${dot(group)}<strong title="${name}">${name}</strong>
      <small>${group.items.length}件</small>${icon(open ? "check" : "chevron-right")}</span>
      ${open && group.items.length ? "" : `<span class="preview" title="${preview}">${preview}</span>`}
    </button>
    ${open ? items.map(workButton).join("") : desktopOpenButton(group.items[0]) + sessionCopyButton(group.items[0]?.sessionTitle)}
    ${open && canFold ? `<button data-op="moreWork" aria-expanded="${showAllWork}">${showAllWork ? "折りたたむ" : "あと" + (group.items.length - 2) + "件を表示"} ${icon(showAllWork ? "chevron-up" : "chevron-down")}</button>` : ""}
  </section>`;
}
function returnWork() {
  const groups = panelGroups();
  return `<section class="returnWork">
    <div class="returnHeading">${icon("pin")}<strong>戻る作業</strong>
    <small>${groups.length}プロジェクト</small>
    <button data-op="switchProject" aria-haspopup="dialog">切り替え ${icon("chevron-down")}</button></div>
    <div class="returnList">${groups.map((g) => projectRow(g, groups.length > 1)).join("") || '<div class="empty">戻る作業はありません</div>'}</div>
  </section>`;
}
function selectProject(key) {
  showAllWork = false;
  selectedProject = key;
  selectedEmpty = !state.groups.some((g) => projectKey(g) === key);
  render();
  const button = app.querySelector(".selected [data-op=project]");
  button?.focus({ preventScroll: true });
  const group = button?.closest(".returnGroup");
  const list = app.querySelector(".returnList");
  if (group && group.offsetHeight > list.clientHeight)
    button.scrollIntoView({ block: "start" });
  else group?.scrollIntoView({ block: "nearest" });
}
let lastResults;
function updateResults() {
  const normalize = (value) => value.normalize("NFKC").toLowerCase().trim();
  const query = normalize(search.value);
  const occupied = new Set(state.groups.map(projectKey));
  const choices = [
    ...state.groups,
    ...state.projectOptions.filter((p) => !occupied.has(projectKey(p))),
  ];
  const active = document.activeElement?.dataset.projectId;
  const html =
    choices
      .filter((p) => normalize(p.project).includes(query))
      .map(
        (p) =>
          `<button class="projectHead" data-project-id="${esc(projectKey(p))}">
    ${dot(p)}<strong title="${esc(p.project)}">${esc(p.project)}</strong>
    <small>${p.items ? p.items.length + "件" : "戻る作業なし"}</small>
    ${projectKey(p) === selectedProject ? icon("check") : ""}</button>`,
      )
      .join("") || '<div class="empty">該当するプロジェクトはありません</div>';
  if (lastResults !== html) {
    lastResults = html;
    results.innerHTML = html;
    if (active !== undefined)
      (
        [...results.children].find((b) => b.dataset.projectId === active) ||
        search
      ).focus();
  }
  paint();
}
search.addEventListener("input", updateResults);
search.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  const first = results.querySelector("button");
  if (event.key === "Enter") first?.click();
  if (event.key === "ArrowDown") {
    event.preventDefault();
    first?.focus();
  }
});
switcher.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button || event.target === switcher) switcher.close();
  if (button?.dataset.projectId !== undefined)
    selectProject(button.dataset.projectId);
});
window.addEventListener("blur", () => switcher.close());
function render() {
  if (mini)
    return renderMini(
      '<label class="picker">' +
        icon("chevrons-up-down") +
        picker() +
        "</label>",
    );
  const workScroll = app.querySelector(".returnList")?.scrollTop || 0;
  const active = document.activeElement;
  let html =
    '<header><span class="brand" aria-hidden="true">' +
    icon("layers") +
    '</span><strong>AI Work Hub</strong><button class="switch" data-op="toggleMini" aria-pressed="' +
    state.mini +
    '">ミニ表示</button><button data-op="close" aria-label="メニューを閉じる">' +
    icon("x") +
    "</button></header>";
  html += runningSummary();
  html += returnWork() + '<div class="feed">';
  for (const [kind, label] of [
    ["unread", "未読"],
    ["waiting", "承認待ち"],
  ]) {
    const rows = state.rows.filter((r) => r.kind === kind);
    if (!rows.length) continue;
    html += `<section class="group ${kind}"><h2>${label} ${rows.length}</h2>`;
    for (const r of rows) {
      html +=
        '<article class="item">' +
        (kind === "unread"
          ? '<button type="button" class="sessionLink" data-op="openSession" data-id="' +
            esc(r.id) +
            '" data-revision="' +
            r.statusRevision +
            '" title="' +
            esc(r.title) +
            '">' +
            icon("chevron-right")
          : "") +
        '<div class="meta"><span>' +
        dot(r) +
        esc(r.project) +
        " · " +
        esc(r.ai) +
        (kind === "unread"
          ? " · " +
            ({ running: "処理中", waiting: "承認待ち", observed: "返答あり" }[
              r.status
            ] || "状態変更")
          : "") +
        "</span><time>" +
        time(r.time) +
        '</time></div><div class="title">' +
        esc(r.title) +
        "</div>";
      if (r.next)
        html += `<div class="next" title="${esc(r.next.title)}">次回メモ　${esc(r.next.title)}</div>`;
      if (kind === "unread") html += "</button>";
      html += desktopOpenButton(r) + sessionCopyButton(r.title);
      html += '<div class="actions">';
      if (r.next)
        html +=
          '<button data-op="pin" data-key="' +
          esc(r.next.key) +
          '" aria-pressed="' +
          (state.pin === r.next.key) +
          '">' +
          icon("pin") +
          (state.pin === r.next.key ? "固定を解除" : "次にする") +
          "</button>";
      if (kind === "unread")
        html +=
          '<button data-op="markRead" data-id="' +
          esc(r.id) +
          '">既読にする</button>';
      if (r.status === "waiting")
        html += '<span class="next">承認は元の会話で判断してください</span>';
      html += "</div></article>";
    }
    html += "</section>";
  }
  if (!state.rows.length)
    html +=
      '<div class="empty">未読・承認待ち・処理中の作業はありません。</div>';
  html +=
    '</div><footer><button data-op="show">アプリを開く</button><span class="next">状態は最終受信に基づきます</span><button data-op="quit">終了</button></footer>';
  const listScroll = document.getElementById("runningList")?.scrollTop || 0;
  const restoreFocus = document.activeElement?.dataset.op === "running";
  const scroll = app.querySelector(".feed")?.scrollTop || 0;
  app.innerHTML = html;
  app.querySelector(".feed").scrollTop = scroll;
  app.querySelector(".returnList").scrollTop = workScroll;
  if (switcher.open) updateResults();
  else if (active.closest(".returnWork"))
    [...app.querySelectorAll(".returnWork button")]
      .find(
        (b) =>
          b.dataset.op === active.dataset.op &&
          b.dataset.key === active.dataset.key,
      )
      ?.focus({ preventScroll: true });
  const list = document.getElementById("runningList");
  if (list) list.scrollTop = listScroll;
  if (restoreFocus)
    app.querySelector('[data-op="running"]')?.focus({ preventScroll: true });
  paint();
}
async function call(op, args = {}) {
  const version = ++generation;
  try {
    const result = await window.desktop.call(op, args);
    if (version !== generation) return;
    if (result) {
      state = result;
      render();
    }
    error.textContent = "";
  } catch {
    if (version === generation) {
      if (op === "taskStatus" || op === "openWorkSession") await call("state");
      error.textContent = "操作できませんでした。もう一度お試しください。";
    }
  }
}
app.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-op]");
  if (!button || !state) return;
  const op = button.dataset.op;
  if (op === "toggleMini" || op === "hideMini")
    return call("mini", { enabled: op === "toggleMini" ? !state.mini : false });
  if (op === "fold") {
    folded = !folded;
    return render();
  }
  if (op === "group") {
    const key = button.dataset.key;
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    return render();
  }
  if (op === "running") {
    runningOpen = !runningOpen;
    button.setAttribute("aria-expanded", String(runningOpen));
    document.getElementById("runningList").hidden = !runningOpen;
    return;
  }
  if (op === "moreWork") {
    showAllWork = !showAllWork;
    render();
    const target = showAllWork
      ? app.querySelectorAll(".selected .miniItem")[2]
      : app.querySelector(".selected [data-op=project]");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (op === "project") return selectProject(button.dataset.key);
  if (op === "switchProject") {
    search.value = "";
    updateResults();
    switcher.showModal();
    results.scrollTop = 0;
    return;
  }
  if (op === "pin" || op === "workPin")
    return call("pin", {
      key: state.pin === button.dataset.key ? null : button.dataset.key,
    });
  if (op === "openWorkSession")
    return call(op, { key: button.dataset.key, id: button.dataset.id });
  if (op === "openSession")
    return call(op, {
      id: button.dataset.id,
      statusRevision: Number(button.dataset.revision),
    });
  if (op === "markRead") {
    const row = state.rows.find((r) => r.id === button.dataset.id);
    if (row)
      return call("markRead", {
        id: row.id,
        statusRevision: row.statusRevision,
      });
    return;
  }
  return call(op);
});
app.addEventListener("change", (event) => {
  if (event.target.matches("select.kind")) {
    const { key, revision } = event.target.dataset;
    void call("taskStatus", {
      key,
      revision: Number(revision),
      status: event.target.value,
    });
  } else if (event.target.matches(".picker select"))
    void call("pin", { key: event.target.value || null });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !mini && !switcher.open) void call("close");
});
window.desktop.onChange(() => call("state"));
void call("state");
