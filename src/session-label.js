"use strict";

const label = (s) => {
  if (s.displayName || s.title) return s.displayName || s.title;
  const folder =
    s.folder?.split(/[\\/]/).filter(Boolean).at(-1) || "作業フォルダ";
  const time = s.sourceUpdatedAt || s.lastObservedAt;
  return (
    folder +
    " · " +
    (time
      ? new Date(time).toLocaleString("ja-JP", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "日時不明")
  );
};

if (typeof module !== "undefined") module.exports = label;
