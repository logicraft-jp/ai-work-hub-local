const { test } = require("node:test");
const assert = require("node:assert/strict");
const { projectDesktop } = require("../src/desktop-state.cjs");
const config = { mode: "registered", paused: [] };
function fixture() {
  return {
    projects: [
      { id: "p", name: "見本" },
      { id: "q", name: "別" },
    ],
    tasks: [],
    completedNext: [],
    sessions: [
      {
        id: "s",
        projectId: "p",
        sourceProjectId: "p",
        provider: "claude",
        kind: "normal",
        status: "running",
        statusRevision: 1,
        resultRevision: 0,
        lastObservedAt: "2026-01-01T00:00:00Z",
        nextItems: [],
        notes: {},
        archived: null,
      },
    ],
  };
}
test("状態優先度、固定、確認状態は独立する", () => {
  const data = fixture(),
    initial = projectDesktop(data, config);
  assert.equal(initial.state.running, 1);
  assert.equal(initial.title, "処理中 1");
  data.sessions[0].status = "observed";
  data.sessions[0].attention = true;
  data.sessions[0].unread = true;
  data.sessions[0].resultRevision = 1;
  data.sessions[0].nextItems = [{ id: "n", text: "確認する" }];
  const changed = projectDesktop(data, config, {
    pin: "next:s:n",
    mini: true,
  });
  assert.equal(changed.state.running, 0);
  assert.equal(changed.state.focus.title, "確認する");
  assert.equal(changed.title, "未読 1");
  assert.equal(changed.state.rows[0].kind, "unread");

  data.sessions[0].unread = false;
  data.sessions[0].status = "waiting";
  data.sessions[0].statusRevision = 2;
  const wait = projectDesktop(data, config);
  assert.equal(wait.state.running, 0);
  assert.equal(wait.title, "承認待ち 1");
  assert.equal(wait.state.rows.length, 1);
});
test("収集元停止と未確認履歴を除外し無効固定を解除する", () => {
  const data = fixture();
  data.sessions[0].projectId = "q";
  assert.equal(
    projectDesktop(data, { ...config, paused: ["p"] }).state.rows.length,
    0,
  );
  data.sessions[0].provider = "codex";
  assert.equal(
    projectDesktop(data, config, { pin: "task:missing" }).state.rows.length,
    0,
  );
  assert.equal(
    projectDesktop(data, config, { pin: "task:missing" }).state.pin,
    null,
  );
});
test("固定の保持と消滅時の代替は手動順序に従う", () => {
  const data = fixture();
  data.tasks = [
    { id: "a", projectId: "p", title: "最初", status: "doing" },
    { id: "b", projectId: "p", title: "指定", status: "todo" },
  ];
  assert.equal(
    projectDesktop(data, config, { pin: "task:b" }).state.focus.title,
    "指定",
  );
  data.tasks[1].status = "done";
  const result = projectDesktop(data, config, { pin: "task:b" });
  assert.equal(result.state.pin, null);
  assert.equal(result.state.focus.title, "最初");
});
test("一覧で作成した未分類の進行中タスクも表示する", () => {
  const data = fixture();
  data.tasks = [
    {
      id: "u",
      projectId: null,
      sessionId: null,
      title: "手順を整理する",
      status: "doing",
    },
  ];
  assert.equal(projectDesktop(data, config).state.focus.key, "task:u");
});
test("処理中は既読と未読の両方をAI別に数え、停止中を除外する", () => {
  const data = fixture(),
    session = data.sessions[0];
  data.sessions.push(
    {
      ...session,
      id: "other",
      provider: "codex",
      title: "テスト",
      unread: true,
    },
    { ...session, id: "third", provider: "codex", title: "追加" },
    { ...session, id: "paused", sourceProjectId: "q" },
  );
  const { state, title } = projectDesktop(data, { ...config, paused: ["q"] });
  assert.equal(state.running, 3);
  assert.deepEqual(state.runningByAI, { Codex: 2, "Claude Code": 1 });
  assert.equal(title, "未読 1");
});
test("旧版の集計設定を無視し、固定とミニ表示を残す", () => {
  const data = fixture();
  data.sessions[0].status = "observed";
  data.sessions[0].nextItems = [{ id: "n", text: "テスト" }];
  const { state } = projectDesktop(data, config, {
    baseline: { since: "old" },
    pin: "next:s:n",
    mini: true,
  });
  assert.equal(state.mini, true);
  assert.equal(state.focus.title, "テスト");
  assert.equal(state.running, 0);
  assert.deepEqual(state.runningByAI, {});
  assert.ok(!("since" in state));
});
test("未読だけを強調し、既読の要確認は含めない", () => {
  const data = fixture(),
    s = data.sessions[0];
  Object.assign(s, { attention: true, status: "observed", unread: false });
  assert.equal(projectDesktop(data, config).title, "");
  for (const status of ["running", "waiting", "observed"]) {
    Object.assign(s, { unread: true, status });
    const { state, title } = projectDesktop(data, config);
    assert.equal(title, "未読 1");
    assert.equal(state.unread, 1);
    assert.equal(state.rows.length, 1);
    assert.equal(state.rows[0].kind, "unread");
    assert.equal(state.running, Number(status === "running"));
  }
});
test("全プロジェクトを優先度と既存順でまとめ、固定しても他を残す", () => {
  const data = fixture();
  data.projects[1].name = data.projects[0].name;
  data.tasks = [
    { id: "q-todo", projectId: "q", title: "別の未着手", status: "todo" },
    { id: "p-todo", projectId: "p", title: "未着手", status: "todo" },
    { id: "u", projectId: null, title: "未分類", status: "doing" },
    { id: "p-doing", projectId: "p", title: "進行中", status: "doing" },
    { id: "p-doing2", projectId: "p", title: "進行中2", status: "doing" },
    { id: "done", projectId: "q", title: "完了", status: "done" },
  ];
  data.sessions[0].nextItems = [{ id: "n", text: "次回" }];
  const original = projectDesktop(data, config).state;
  assert.deepEqual(
    original.groups.map((g) => g.projectId),
    [null, "p", "q"],
  );
  assert.deepEqual(
    original.groups[1].items.map((c) => c.key),
    ["task:p-doing", "task:p-doing2", "next:s:n", "task:p-todo"],
  );
  assert.equal(original.groups[0].project, "未分類");
  const pinned = projectDesktop(data, config, { pin: "task:q-todo" }).state;
  assert.equal(pinned.focus.key, "task:q-todo");
  assert.deepEqual(
    pinned.groups.map((g) => g.projectId),
    ["q", null, "p"],
  );
  assert.deepEqual(pinned.choices, original.choices);
  assert.equal(
    pinned.groups.flatMap((g) => g.items).length,
    original.choices.length,
  );
  assert.equal(pinned.groups[0].project, pinned.groups[2].project);
});
test("未着手も自動選択し、停止と完了と対象消滅を反映する", () => {
  const data = fixture();
  data.tasks = [
    { id: "a", projectId: "p", title: "停止する仕事", status: "todo" },
    { id: "b", projectId: null, title: "未分類", status: "todo" },
  ];
  assert.equal(projectDesktop(data, config).state.focus.key, "task:a");
  const paused = projectDesktop(
    data,
    { ...config, paused: ["p"] },
    { pin: "task:a" },
  ).state;
  assert.equal(paused.pin, null);
  assert.equal(paused.focus.key, "task:b");
  assert.deepEqual(
    paused.groups.map((g) => g.projectId),
    [null],
  );
  data.tasks[1].status = "done";
  const empty = projectDesktop(data, { ...config, paused: ["p"] }).state;
  assert.deepEqual(empty.groups, []);
  assert.equal(empty.focus, null);
});

test("切り替えは作業のない登録先を含め、停止中・未設定を除外する", () => {
  const data = fixture();
  const { state } = projectDesktop(data, { ...config, paused: ["q"] });
  assert.deepEqual(state.projectOptions, [{ projectId: "p", project: "見本" }]);
  assert.deepEqual(projectDesktop(data, {}).state.projectOptions, []);
});

test("作業のコピー名は関連セッションの本体見出しに一致する", () => {
  const data = fixture();
  data.sessions[0].title = "取得名";
  data.sessions[0].displayName = "検索用の表示名";
  data.sessions[0].folder = "/sample/first";
  data.sessions[0].nextItems = [{ id: "memo", text: "本文" }];
  data.sessions.push({
    ...data.sessions[0],
    id: "other",
    projectId: "q",
    sourceProjectId: "q",
    title: "別セッション",
    displayName: "",
    nextItems: [],
  });
  data.tasks = [
    {
      id: "a",
      title: "同名タスク",
      status: "doing",
      projectId: "p",
      sessionId: "s",
    },
    {
      id: "b",
      title: "同名タスク",
      status: "doing",
      projectId: "q",
      sessionId: "other",
    },
    {
      id: "alone",
      title: "単独",
      status: "todo",
      projectId: "p",
      sessionId: null,
    },
  ];
  let state = projectDesktop(data, config).state;
  const title = (key) =>
    state.choices.find((item) => item.key === key)?.sessionTitle;
  assert.equal(title("task:a"), "検索用の表示名");
  assert.equal(title("task:b"), "別セッション");
  assert.equal(title("next:s:memo"), "検索用の表示名");
  assert.equal(title("task:alone"), null);
  assert.equal(
    state.rows.find((row) => row.id === "s").title,
    "検索用の表示名",
  );
  data.sessions[0].title = "";
  data.sessions[0].displayName = "";
  const label = require("../src/session-label.js");
  state = projectDesktop(data, config).state;
  assert.equal(title("task:a"), label(data.sessions[0]));
  assert.equal(
    state.rows.find((row) => row.id === "s").title,
    label(data.sessions[0]),
  );
  state = projectDesktop(data, { ...config, paused: ["p"] }).state;
  assert.equal(title("task:a"), undefined);
  assert.equal(title("next:s:memo"), undefined);
  assert.equal(title("task:b"), "別セッション");
});
