// The dialog lives outside <main> so live Hook updates cannot reset selections.
const finder = $("#finder");
let finderEpoch = 0,
  found = null,
  picked = new Set(),
  committing = false;
const finderDate = new Intl.DateTimeFormat("ja-JP", {
  year: "numeric",
  month: "short",
  day: "numeric",
});
function openFinder() {
  $("#historyAI").value = "all";
  $("#historyPeriod").value = "0";
  $("#includeTemp").checked = false;
  $("#withHistory").checked = true;
  $("#findName").value = "";
  finder.scrollTop = 0;
  finder.showModal();
  void searchProjects();
}
function visibleRows() {
  const query = $("#findName").value.trim().toLowerCase();
  return (found?.rows || []).filter((r) =>
    r.path.toLowerCase().includes(query),
  );
}
function updatePick() {
  const count = picked.size,
    rows = visibleRows(),
    all = $("#allFound");
  const checked = rows.filter((r) => picked.has(r.id)).length;
  $("#otherPicks").textContent =
    count > checked
      ? "絞り込みで隠れた " + (count - checked) + "件も選択中です。"
      : "";
  $("#clearPicks").hidden = count === checked;
  all.checked = !!checked && checked === rows.length;
  all.indeterminate = checked > 0 && checked < rows.length;
  all.disabled = !rows.length;
  const sessions = (found?.rows || []).reduce(
    (n, r) => n + (picked.has(r.id) ? r.codex + r.claude : 0),
    0,
  );
  $("#registerFound").textContent = count
    ? count +
      "件を登録" +
      ($("#withHistory").checked ? "（履歴 " + sessions + "件）" : "")
    : "登録する";
  $("#registerFound").disabled = $("#hideFound").disabled =
    !count || committing;
}
function drawFound() {
  const rows = visibleRows();
  $("#finderTools").hidden = !found?.rows.length;
  $("#foundRows").innerHTML = rows
    .map(
      (r) =>
        `<label class="found"><input type="checkbox" value="${esc(r.id)}" ${picked.has(r.id) ? "checked" : ""}/><span class="foundName"><b>${esc(r.name)}</b><small>${esc(r.path)}</small></span><span class="foundStats"><span>Codex ${r.codex}件　Claude Code ${r.claude}件</span><small>最終利用　${r.latest == null ? "不明" : finderDate.format(r.latest)}</small></span></label>`,
    )
    .join("");
  const n = found?.rows.length;
  if (found) {
    const partial = found.failed.map(ai).join("、");
    $("#finderStatus").textContent =
      (partial ? partial + " の履歴を取得できませんでした。" : "") +
      (n
        ? rows.length + " / " + n + " 件の候補"
        : found.failed.length
          ? ""
          : "未登録の候補はありません。");
    $("#finderStatus").className = partial ? "problem" : "";
    $("#omitted").innerHTML =
      [
        found.temporaryCount
          ? "一時フォルダの履歴 " + found.temporaryCount + "件"
          : "",
        found.skipped
          ? "場所を確認できない履歴など " + found.skipped + "件"
          : "",
      ]
        .filter(Boolean)
        .join("、") +
      (found.temporaryCount || found.skipped ? " を除外　" : "") +
      (found.hiddenTotal
        ? `<button id="resetHidden">非表示をすべて解除（${found.hiddenTotal}件）</button>`
        : "");
  }
  updatePick();
}
async function searchProjects() {
  if (committing) return;
  const version = ++finderEpoch;
  found = null;
  picked.clear();
  drawFound();
  $("#omitted").textContent = "";
  $("#finderStatus").className = "";
  $("#finderStatus").textContent = "履歴を検索しています…";
  $("#rescan").disabled = true;
  try {
    const result = await call("searchProjects", {
      provider: $("#historyAI").value,
      days: Number($("#historyPeriod").value),
      includeTemp: $("#includeTemp").checked,
    });
    if (version !== finderEpoch) return;
    found = result;
    drawFound();
  } catch {
    if (version === finderEpoch)
      $("#finderStatus").textContent =
        "検索できませんでした。アクセス権を確認して再検索してください。";
  } finally {
    if (version === finderEpoch) $("#rescan").disabled = false;
  }
}
function dismissFinder() {
  if (committing) return;
  finderEpoch++;
  finder.close();
  found = null;
  picked.clear();
  drawFound();
  $("#omitted").textContent = "";
  void call("cancelSearch").catch(() => {});
}
finder.addEventListener("cancel", (e) => {
  e.preventDefault();
  dismissFinder();
});
finder.addEventListener("change", (e) => {
  const el = e.target;
  if (["historyAI", "historyPeriod", "includeTemp"].includes(el.id))
    return void searchProjects();
  if (committing) return;
  if (el.id === "allFound") {
    for (const r of visibleRows())
      el.checked ? picked.add(r.id) : picked.delete(r.id);
    return drawFound();
  }
  if (el.closest("#foundRows"))
    el.checked ? picked.add(el.value) : picked.delete(el.value);
  updatePick();
});
$("#findName").addEventListener("input", drawFound);
finder.addEventListener("click", async (e) => {
  e.stopPropagation();
  const id = e.target.closest("button")?.id;
  if (!id || committing) return;
  if (["cancelFinder", "dismissFinder"].includes(id)) return dismissFinder();
  if (id === "rescan") return searchProjects();
  if (id === "clearPicks") {
    picked.clear();
    return drawFound();
  }
  const ids = [...picked];
  committing = true;
  for (const el of finder.querySelectorAll("select,input")) el.disabled = true;
  updatePick();
  try {
    if (id === "registerFound") {
      const result = await call("registerProjects", {
        ids,
        includeHistory: $("#withHistory").checked,
      });
      committing = false;
      dismissFinder();
      reports = [];
      await refresh();
      message(
        result.registered +
          "件を登録しました" +
          (result.imported
            ? "。履歴 " + result.imported + "件を取り込みました"
            : ""),
      );
    } else if (id === "hideFound") {
      found.hiddenTotal = await call("hideProjects", { ids });
      found.rows = found.rows.filter((r) => !picked.has(r.id));
      picked.clear();
      drawFound();
    } else if (id === "resetHidden") {
      await call("resetHidden");
      committing = false;
      await searchProjects();
    }
  } catch {
    $("#finderStatus").textContent =
      "変更できませんでした。フォルダの場所と登録状況を確認して再検索してください。";
    $("#finderStatus").className = "problem";
  } finally {
    committing = false;
    for (const el of finder.querySelectorAll("select,input"))
      el.disabled = false;
    updatePick();
  }
});
