import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const asset = path => new URL("../assets/" + path, import.meta.url);
const read = async path => JSON.parse(await readFile(asset(path), "utf8"));

export async function munichOverlay() {
  const [districts, basins, crosswalk] = await Promise.all([
    read("nuts3-de.geojson"), read("hydrobasins-de-level8.geojson"), read("basin-nuts3-crosswalk.json")
  ]);
  const district = districts.features.find(feature => feature.properties.NUTS_ID === "DE212");
  const rows = crosswalk.filter(row => row.NUTS_ID === "DE212").sort((a,b) => b.overlap_km2 - a.overlap_km2);
  const shapes = new Map(basins.features.map(feature => [String(feature.properties.HYBAS_ID), feature.geometry]));
  const rings = shape => shape.type === "MultiPolygon" ? shape.coordinates.flat() : shape.coordinates;
  const points = rings(district.geometry).flat();
  const bounds = axis => {
    const values = points.map(point => point[axis]);
    const low = Math.min(...values), high = Math.max(...values);
    return [(low + high) / 2, high - low];
  };
  const [lon, width] = bounds(0);
  const [lat, height] = bounds(1);
  // Local projection for the drawing only. The table uses the exact-area crosswalk.
  const scaleX = Math.cos(lat * Math.PI / 180);
  const scale = 237 / Math.max(width * scaleX, height);
  const path = shape => rings(shape).map(ring => "M" + ring.map(([x, y]) =>
    (148 + (x - lon) * scale * scaleX).toFixed(1) + "," + (177 - (y - lat) * scale).toFixed(1)).join(" ") + "Z").join("");
  const palette = ["#075951", "#328079", "#67aa97", "#a6ceac", "#c5da97", "#f2ce87", "#da9259", "#af562e"];
  const colours = rows.map((row, i) => `<path fill="${palette[i]}" d="${path(shapes.get(String(row.HYBAS_ID)))}"/>`).join("\n    ");
  const legend = rows.map((row, i) => {
    const amount = row.district_share < .0001 ? "&lt;0.01" : (row.district_share * 100).toFixed(1);
    return `<g transform="translate(296 ${77 + i * 29})"><rect y="-12" width="14" height="14" rx="3" fill="${palette[i]}"/><text x="23">${row.HYBAS_ID}</text><text x="216" text-anchor="end" font-weight="600">${amount}%</text></g>`;
  }).join("\n    ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 328" font-family="Segoe UI, Arial, sans-serif" fill="#102f39">
  <title>Munich district, DE212. Share of district area by basin</title>
  <rect width="540" height="328" fill="#eaf3ee"/>
  <defs>
    <path id="boundary" d="${path(district.geometry)}"/>
    <clipPath id="district"><use href="#boundary" clip-rule="evenodd"/></clipPath>
    <clipPath id="extent"><rect x="17" y="52" width="258" height="250" rx="5"/></clipPath>
    <g id="basins" stroke="#fff" stroke-width="1" stroke-linejoin="round">
      ${colours}
    </g>
  </defs>
  <g font-size="17" font-weight="600"><text x="20" y="33">Munich · DE212</text><text x="296" y="33">Basin ID</text><text x="512" y="33" text-anchor="end">Area share</text></g>
  <use href="#basins" clip-path="url(#extent)" opacity=".18"/>
  <use href="#basins" clip-path="url(#district)"/>
  <use href="#boundary" fill="none" stroke="#183b41" stroke-width="1.7" stroke-linejoin="round"/>
  <g font-size="16" style="font-variant-numeric:tabular-nums">
    ${legend}
  </g>
</svg>\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await writeFile(asset("portfolio/munich-overlap.svg"), await munichOverlay());
}
