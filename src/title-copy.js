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
