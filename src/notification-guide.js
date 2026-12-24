"use strict";
(() => {
  const guide = document.getElementById("notificationGuide");
  const title = document.getElementById("notificationGuideTitle");
  const detail = document.getElementById("notificationGuideDetail");
  const action = document.getElementById("notificationAction");
  const steps =
    "システム設定 → 通知 → AI Work Hub Local で「通知を許可」をオンにしてください。";
  let dismissed = false;
  let status = "unknown";
  let sequence = 0;
  async function call(op) {
    const result = await hub.call(op);
    if (!result.ok) throw Error();
    return result.value;
  }
  function render() {
    guide.hidden = dismissed || !["denied", "undetermined"].includes(status);
    if (guide.hidden) return;
    const denied = status === "denied";
    title.textContent = denied
      ? "Macの通知がオフになっています"
      : "作業の完了をMacの通知で受け取れます";
    detail.textContent = denied
      ? steps
      : "処理の開始や応答の完了を音なしでお知らせします。";
    action.textContent = denied ? "通知設定を開く" : "通知を許可";
  }
  async function refresh() {
    if (dismissed || action.disabled) return;
    const current = ++sequence;
    let value;
    try {
      value = await call("notificationStatus");
    } catch {
      value = "unknown";
    }
    if (current !== sequence) return;
    status = value;
    render();
  }
  action.addEventListener("click", async () => {
    ++sequence;
    action.disabled = true;
    try {
      if (status === "denied") {
        const opened = await call("openNotificationSettings");
        detail.textContent = opened
          ? steps
          : "通知設定を開けませんでした。" + steps;
      } else {
        const result = await call("requestNotifications");
        if (result === "unknown") {
          detail.textContent = "許可を確認できませんでした。" + steps;
          return;
        }
        status = result;
        render();
      }
    } catch {
      detail.textContent = "操作できませんでした。" + steps;
    } finally {
      action.disabled = false;
    }
  });
  document
    .getElementById("dismissNotificationGuide")
    .addEventListener("click", () => {
      dismissed = true;
      ++sequence;
      guide.hidden = true;
    });
  window.addEventListener("focus", refresh);
  void refresh();
})();
