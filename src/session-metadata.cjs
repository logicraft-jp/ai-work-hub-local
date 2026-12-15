"use strict";
const nativeId = (id) =>
  typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(id);
function metadata(row) {
  const result = {};
  if (["normal", "exec", "subagent"].includes(row?.kind))
    result.kind = row.kind;
  if (
    row?.kind === "subagent" &&
    nativeId(row.parentId) &&
    row.parentId !== row.id
  )
    result.parentId = row.parentId;
  return result;
}
function codexMetadata(row) {
  const source = row?.source;
  const subagent =
    source &&
    typeof source === "object" &&
    (Object.hasOwn(source, "subagent") || Object.hasOwn(source, "subAgent"));
  const parent =
    row?.parentThreadId ??
    (subagent &&
      (source.subAgent ?? source.subagent)?.thread_spawn?.parent_thread_id);
  const result = {};
  if (subagent && nativeId(parent) && parent !== row.id)
    result.parentId = parent;
  if (subagent) result.kind = "subagent";
  else if (source === "exec") result.kind = "exec";
  else if (
    ["cli", "vscode", "mcp", "appServer"].includes(source) ||
    (source &&
      typeof source === "object" &&
      (Object.hasOwn(source, "custom") || Object.hasOwn(source, "internal")))
  )
    result.kind = "normal";
  return result;
}
module.exports = { metadata, codexMetadata };
