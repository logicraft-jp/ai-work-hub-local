const palette = {
  blue: { name: "青", hex: "#2965D6" },
  orange: { name: "オレンジ", hex: "#CE5909" },
  teal: { name: "青緑", hex: "#00857C" },
  purple: { name: "紫", hex: "#8742CB" },
  pink: { name: "ピンク", hex: "#CB3379" },
  green: { name: "緑", hex: "#538215" },
  brown: { name: "茶", hex: "#925233" },
  sky: { name: "水色", hex: "#0087B8" },
};
const isHex = (value) => /^#[0-9a-f]{6}$/i.test(value);
const colorHex = (value) => palette[value]?.hex ?? value;
const colorKey = (id) => "awh-project-color:" + id;
