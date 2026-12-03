import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = '/home/antigravity/city-sim-3d';
const DIST_HTML = path.join(ROOT, 'dist/index.html');
const OUT_HTML = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/02fc3858-cbd6-4bdb-b0fb-2a0b6e7acce2/city_sim_3d.html';

const texNames = [
  'grass', 'grass_normal',
  'pbr_brick_albedo', 'pbr_brick_normal',
  'pbr_stone_albedo', 'pbr_stone_normal',
  'pbr_roof_albedo', 'pbr_roof_normal',
  'pbr_cobble_albedo', 'pbr_cobble_normal',
  'road_2lane', 'road_4lane', 'road_6lane', 'road_highway',
  'road_intersection', 'road_roundabout'
];
const modelNames = [
  'anno_r1_a', 'anno_r1_b', 'anno_r2_a', 'anno_r2_b',
  'anno_c1_a', 'anno_c2_a', 'anno_c2_b',
  'anno_i1_a', 'anno_i1_b',
  'power_plant', 'depot_trash', 'depot_death', 'depot_bus', 'park',
  'anno_tree_oak', 'anno_tree_linden',
  'car_sedan', 'truck_freight', 'bus_transit', 'truck_garbage', 'car_hearse'
];

const pyScript = `
import os, io, json, base64
from PIL import Image

root = "/home/antigravity/city-sim-3d/public/textures"
names = ${JSON.stringify(texNames)}
out = {}
for n in names:
    p = os.path.join(root, n + ".png")
    img = Image.open(p).convert("RGB")
    if img.width > 384:
        img = img.resize((384, 384), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=86, optimize=True)
    out[n] = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
print(json.dumps(out))
`;
const embeddedTex = JSON.parse(execFileSync('python3', ['-c', pyScript], { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }));

const embeddedModels = {};
for (const name of modelNames) {
  const buf = fs.readFileSync(path.join(ROOT, 'public/models', `${name}.glb`));
  embeddedModels[name] = buf.toString('base64');
}

let html = fs.readFileSync(DIST_HTML, 'utf8');
const jsMatch = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!jsMatch) throw new Error('Could not find built script tag in dist/index.html');
const jsPath = path.join(ROOT, 'dist', jsMatch[1].replace(/^\//, ''));
const jsCode = fs.readFileSync(jsPath, 'utf8');

const assetScript = `<script>
window.__EMBEDDED_TEXTURES__ = ${JSON.stringify(embeddedTex)};
window.__EMBEDDED_MODELS__ = ${JSON.stringify(embeddedModels)};
window.addEventListener('error', function(e) {
  var el = document.getElementById('load-status');
  if (el) { el.style.color = '#f87171'; el.textContent = '运行错误: ' + (e.message || e); }
});
</script>
<script>
(function(){
${jsCode.replace(/<\/script>/gi, '<\\/script>')}
})();
</script>`;

html = html.replace(jsMatch[0], '');
html = html.replace(/<\/body>/i, () => `${assetScript}\n</body>`);
fs.writeFileSync(OUT_HTML, html, 'utf8');
console.log('Packed Anno-grade 3D HTML artifact:', OUT_HTML, `(${(fs.statSync(OUT_HTML).size / 1024).toFixed(1)} KB)`);
