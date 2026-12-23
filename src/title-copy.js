"use strict";

// Keep the full copy target separate from the visible row text.
function titleCopyButton(text, action = "タイトルをコピー") {
  return `<button type="button" class="titleCopy" data-copy-title="${esc(text)}" title="${esc(action)}" aria-label="${esc(action)}"></button>`;
}

const copyTimers = new WeakMap();
document.addEventListener(
  "click",
  async (event) => {
    const button = event.target.closest(".titleCopy");
    if (!button) return;
    event.stopPropagation();
    const status = document.getElementById("titleCopyStatus");
    clearTimeout(copyTimers.get(button));
    button.classList.remove("copied");
    try {
      const args = { text: button.dataset.copyTitle };
      if (window.desktop) await window.desktop.call("copyTitle", args);
      else if (!(await window.hub.call("copyTitle", args)).ok) throw Error();
      button.classList.add("copied");
      status.textContent = "コピーしました";
      status.classList.remove("failed");
    } catch {
      status.textContent = "コピーできませんでした";
      status.classList.add("failed");
    }
    copyTimers.set(
      button,
      setTimeout(() => button.classList.remove("copied"), 1300),
    );
    clearTimeout(copyTimers.get(status));
    copyTimers.set(
      status,
      setTimeout(() => {
        status.textContent = "";
        status.classList.remove("failed");
      }, 2500),
    );
  },
  true,
);

function desktopOpenButton(item, full = false) {
  if (!item?.desktopProvider) return "";
  const name = item.desktopProvider === "codex" ? "Codex" : "Claude";
  return `<button type="button" class="desktopOpen ${full ? "primary" : ""}" data-open-desktop="${esc(item.sessionId || item.id)}" title="${name}で開く" aria-label="${name}で開く">${full ? "デスクトップで開く" : ""}</button>`;
}
document.addEventListener(
  "click",
  async (event) => {
    const button = event.target.closest("button[data-open-desktop]");
    if (!button) return;
    event.stopPropagation();
    event.preventDefault();
    const status = document.getElementById("titleCopyStatus");
    clearTimeout(copyTimers.get(status));
    button.disabled = true;
    try {
      const args = { id: button.dataset.openDesktop };
      if (window.desktop) await window.desktop.call("openDesktop", args);
      else if (!(await window.hub.call("openDesktop", args)).ok) throw Error();
      status.textContent = "";
      status.classList.remove("failed");
    } catch {
      status.textContent =
        "デスクトップで開けませんでした。アプリのインストールとセッションを確認してください。";
      status.classList.add("failed");
      copyTimers.set(
        status,
        setTimeout(() => {
          status.textContent = "";
          status.classList.remove("failed");
        }, 5000),
      );
    } finally {
      button.disabled = false;
    }
  },
  true,
);
