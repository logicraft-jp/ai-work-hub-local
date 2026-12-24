// Shared by the task list and the session detail. Keep selections across live redraws.
const taskFilters = { project: "", status: "", session: "" };
const newTaskTarget = { project: "", session: "" };
const taskStates = [
  ["todo", "未着手"],
  ["doing", "進行中"],
  ["done", "完了"],
];
function taskSelect(id, name, value, choices) {
  return `<select id="${id}" aria-label="${name}">${choices.map(([key, text]) => `<option value="${esc(key)}" ${key === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
}
function taskProjectField(id, value, filter = false) {
  const choices = filter
    ? [
        ["", "すべてのプロジェクト"],
        ["none", "未所属"],
      ]
    : [["", "未所属"]];
  for (const p of state.projects) choices.push([p.id, p.name]);
  return `<div class="taskProjectField">${projectDot(value)}${taskSelect(id, filter ? "プロジェクトで絞り込み" : "所属プロジェクト", value, choices)}</div>`;
}
function taskSessionChoices(projectId) {
  return state.sessions
    .filter((s) => !projectId || (s.projectId || "none") === projectId)
    .map((s) => [
      s.id,
      `${ai(s.provider)} · ${label(s)}${!projectId ? " · " + project(s.projectId) : ""}`,
    ]);
}
function taskMatches(t) {
  return (
    (!taskFilters.project || (t.projectId || "none") === taskFilters.project) &&
    (!taskFilters.status || t.status === taskFilters.status) &&
    (!taskFilters.session || (t.sessionId || "none") === taskFilters.session)
  );
}
function taskComposer(s) {
  const input =
    '<textarea id="newTask" aria-label="タスク名" placeholder="タスク名（Enter で改行、⌘+Enter で追加）" maxlength="1000" rows="2"></textarea>';
  const add = btn("addTask", "追加", "plus", "primary");
  if (s) return `<div class="line">${input}${add}</div>`;
  return `<div class="taskFilters">
    ${taskProjectField("taskProjectFilter", taskFilters.project, true)}
    ${taskSelect("taskStatusFilter", "状態で絞り込み", taskFilters.status, [["", "すべての状態"], ...taskStates])}
    ${taskSelect("taskSessionFilter", "セッションで絞り込み", taskFilters.session, [["", "すべてのセッション"], ["none", "未紐づけ"], ...taskSessionChoices(taskFilters.project)])}
  </div><div class="taskComposer">${input}<div class="taskFields">
    ${taskProjectField("newTaskProject", newTaskTarget.project)}
    ${taskSelect("newTaskSession", "関連セッション", newTaskTarget.session, [["", "セッションを選択（任意）"], ...taskSessionChoices(newTaskTarget.project)])}
    ${add}</div></div>`;
}
function setNewTaskProject() {
  newTaskTarget.project =
    taskFilters.project === "none" ? "" : taskFilters.project;
  newTaskTarget.session = "";
}
function changeTaskSelection(el) {
  switch (el.id) {
    case "taskProjectFilter":
      taskFilters.project = el.value;
      taskFilters.session = "";
      setNewTaskProject();
      break;
    case "taskStatusFilter":
      taskFilters.status = el.value;
      break;
    case "taskSessionFilter": {
      taskFilters.session = el.value;
      setNewTaskProject();
      const s = find(el.value);
      if (s) {
        newTaskTarget.project = s.projectId || "";
        newTaskTarget.session = s.id;
      }
      break;
    }
    case "newTaskProject":
      newTaskTarget.project = el.value;
      newTaskTarget.session = "";
      break;
    case "newTaskSession":
      newTaskTarget.session = el.value;
      if (el.value) newTaskTarget.project = find(el.value).projectId || "";
      break;
    default:
      return false;
  }
  render();
  return true;
}
function resetMissingTargets() {
  const missing = (id) =>
    id && id !== "none" && !state.projects.some((p) => p.id === id);
  if (missing(taskFilters.project)) taskFilters.project = "";
  const filterSession = find(taskFilters.session);
  if (
    taskFilters.session !== "none" &&
    (!filterSession ||
      (taskFilters.project &&
        (filterSession.projectId || "none") !== taskFilters.project))
  )
    taskFilters.session = "";
  const target = find(newTaskTarget.session);
  if (
    missing(newTaskTarget.project) ||
    (newTaskTarget.session &&
      (!target || (target.projectId || "") !== newTaskTarget.project))
  ) {
    setNewTaskProject();
    message("登録先が変更されました。タスクの所属を確認してください。", true);
  }
}
function taskRelation(t) {
  const s = t.sessionId && find(t.sessionId);
  return s
    ? btn("related", esc(label(s)), "link", "link", s.id)
    : btn("attachTask", "セッションを紐づける", "plus", "link", t.id);
}
function drawTaskSessions() {
  const q = $("#taskSessionSearch").value.trim().toLowerCase();
  const options = [["", "紐づけなし"]];
  for (const s of state.sessions) {
    if (
      s.id !== taskEdit.sessionId &&
      taskEdit.projectId &&
      s.projectId !== taskEdit.projectId
    )
      continue;
    const text = `${ai(s.provider)}　${label(s)}${!taskEdit.projectId || s.projectId !== taskEdit.projectId ? " · " + project(s.projectId) : ""}`;
    if (s.id === taskEdit.sessionId || text.toLowerCase().includes(q))
      options.push([s.id, text]);
  }
  $("#taskSessionOptions").innerHTML =
    options
      .map(
        ([id, text]) =>
          `<label><input type="radio" name="taskSession" value="${esc(id)}" ${id === (taskEdit.sessionId || "") ? "checked" : ""}><span>${esc(text)}</span></label>`,
      )
      .join("") +
    (options.length === 1
      ? "<small>該当するセッションがありません</small>"
      : "");
}
function drawTaskProject() {
  $("#taskEditProjectField").innerHTML = taskProjectField(
    "taskEditProject",
    taskEdit.projectId || "",
  );
  paintDots(taskEditDialog);
}
function openTaskEditor(task, attach) {
  taskEdit = {
    original: task,
    projectId: task.projectId,
    sessionId: task.sessionId,
  };
  taskEditText.value = task.title;
  taskEditError.textContent = "";
  $("#taskSessionSearch").value = "";
  drawTaskProject();
  drawTaskSessions();
  taskEditDialog.showModal();
  if (attach) $("#taskSessionSearch").focus();
  $("#taskSessionOptions input:checked")?.scrollIntoView({ block: "nearest" });
}
function changeTaskEditor(el) {
  if (el.id === "taskEditProject") {
    taskEdit.projectId = el.value || null;
    taskEdit.sessionId = null;
    $("#taskSessionSearch").value = "";
    drawTaskProject();
    $("#taskEditProject").focus();
    drawTaskSessions();
  } else if (el.name === "taskSession") {
    taskEdit.sessionId = el.value || null;
    if (el.value) {
      const session = find(el.value);
      if (!session) {
        taskEdit.sessionId = null;
        drawTaskSessions();
        taskEditError.textContent =
          "セッションが見つかりません。選択し直してください。";
        return;
      }
      if (taskEdit.projectId !== session.projectId) {
        taskEdit.projectId = session.projectId;
        drawTaskProject();
        drawTaskSessions();
        $("#taskSessionOptions input:checked")?.focus();
      }
    }
  }
}
function confirmTaskChange() {
  const { original, projectId, sessionId } = taskEdit;
  const changes = [];
  if (original.projectId && original.projectId !== projectId)
    changes.push(
      `所属を「${project(original.projectId)}」から「${projectId ? project(projectId) : "未所属"}」に変更します。`,
    );
  if (original.sessionId && sessionId && original.sessionId !== sessionId)
    changes.push("関連セッションを付け替えます。");
  return (
    !changes.length || window.confirm(changes.join("\n") + "\n保存しますか？")
  );
}

let linkTarget,
  linking = false;
const linkDialog = document.querySelector("#linkTaskDialog");
const linkButton = linkDialog.querySelector('[data-action="confirmLinkTasks"]');
linkDialog.addEventListener("cancel", (e) => {
  if (linking) e.preventDefault();
});
function drawLinkTasks() {
  const q = $("#linkTaskSearch").value.trim().toLowerCase();
  const groups = [];
  for (const id of new Set([linkTarget.projectId, null])) {
    const matches = linkTarget.tasks.filter(
      (t) => t.projectId === id && t.title.toLowerCase().includes(q),
    );
    if (!matches.length) continue;
    groups.push(
      `<strong>${id ? projectLabel(id) : "未所属"}</strong>` +
        matches
          .map(
            (t) =>
              `<label><input type="checkbox" value="${esc(t.id)}" ${linkTarget.checked.has(t.id) ? "checked" : ""}><span>${esc(t.title)}</span></label>`,
          )
          .join(""),
    );
  }
  $("#linkTaskOptions").innerHTML =
    groups.join("") || "<small>該当する未紐づけのタスクがありません</small>";
  paintDots(linkDialog);
  updateLinkButton();
}
function updateLinkButton() {
  const count = linkTarget.checked.size;
  linkButton.disabled = linking || !count;
  linkButton.textContent = count ? count + "件を紐づける" : "紐づける";
}
function openLinkTasks(s) {
  linkTarget = {
    sessionId: s.id,
    projectId: s.projectId,
    checked: new Set(),
    tasks: state.tasks.filter(
      (t) => !t.sessionId && (!t.projectId || t.projectId === s.projectId),
    ),
  };
  $("#linkTaskSearch").value = "";
  $("#linkTaskError").textContent = "";
  $("#linkTaskTarget").innerHTML =
    `${projectLabel(s.projectId)}<strong>${icon("link")}${esc(label(s))}</strong>`;
  drawLinkTasks();
  linkDialog.showModal();
}
async function confirmLinkTasks() {
  if (linkButton.disabled) return;
  const { sessionId, projectId, tasks, checked } = linkTarget;
  linking = true;
  $("#linkTaskOptions").inert = true;
  updateLinkButton();
  try {
    await call("linkTasks", {
      sessionId,
      projectId,
      tasks: tasks
        .filter((t) => checked.has(t.id))
        .map((t) => ({ id: t.id, expectedRevision: t.revision })),
    });
    linkDialog.close();
    message(checked.size + "件のタスクを紐づけました");
  } catch {
    $("#linkTaskError").textContent =
      "紐づけできませんでした。最新の状態で開き直してください。";
  } finally {
    linking = false;
    $("#linkTaskOptions").inert = false;
    updateLinkButton();
  }
  await refresh();
}
