// Contract fixture only: exercises React integration; never represents real AMap rendering.
const state = window.__locaTest = { maps: [], layers: [], sources: [], selected: '330000', renders: 0, destroyed: 0 };
class MockMap {
  constructor(node) {
    this.node = node; this.handlers = {}; this.zoom = 4; this.center = [104, 35]; this.fitCalls = 0;
    node.textContent = 'SDK contract fixture (not a real map)';
    for (const event of ['click', 'mousemove', 'mouseout']) node.addEventListener(event, e => this.emit(event, { pixel: { getX: () => e.offsetX, getY: () => e.offsetY } }));
    state.maps.push(this);
  }
  on(name, fn) { (this.handlers[name] ||= new Set()).add(fn); }
  off(name, fn) { this.handlers[name]?.delete(fn); }
  emit(name, payload = {}) { this.handlers[name]?.forEach(fn => fn(payload)); }
  resize() {}
  setZoom(zoom) { this.zoom = zoom; this.emit('zoomchange'); }
  getCenter() { return this.center; }
  setCenter(center) { this.center = center; this.emit('mapmove'); }
  getZoom() { return this.zoom; }
  setBounds(bounds) { this.bounds = bounds; this.center = [(bounds.sw[0] + bounds.ne[0]) / 2, (bounds.sw[1] + bounds.ne[1]) / 2]; this.fitCalls++; this.zoom = bounds.ne[0] - bounds.sw[0] > 20 ? 4 : 8; this.emit('moveend'); }
  setPitch() {}
  setRotation() {}
  lngLatToContainer([x, y]) {
    const { sw, ne } = this.bounds || { sw: [73, 18], ne: [135, 54] };
    return { getX: () => 50 + (x - sw[0]) / (ne[0] - sw[0]) * (this.node.clientWidth - 100), getY: () => 50 + (ne[1] - y) / (ne[1] - sw[1]) * (this.node.clientHeight - 150) };
  }
  destroy() { state.destroyed++; this.handlers = {}; this.node.textContent = ''; }
}
class Source {
  constructor({ data }) { this.data = data; this.disposed = false; state.sources.push(this); }
  destroy() { this.disposed = true; }
}
class Layer {
  constructor() { state.layers.push(this); }
  setSource(source) { this.source = source; }
  setStyle(style) { this.style = style; }
  queryFeature(pos) {
    if (!Array.isArray(pos) || pos.length !== 2) throw new Error('queryFeature expects [x,y]');
    return this.source?.data.features.find(f => String(f.properties.adcode) === state.selected);
  }
  hide() { this.visible = false; }
  show() { this.visible = true; }
}
const AMap = { Map: MockMap, Bounds: class { constructor(sw, ne) { this.sw = sw; this.ne = ne; } } };
const Loca = {
  Container: class { requestRender() { state.renders++; } destroy() {} },
  GeoJSONSource: Source, PolygonLayer: Layer, LineLayer: Layer,
  AmbientLight: class {}, DirectionalLight: class {},
};
export async function loadLocaSdk() {
  await new Promise(resolve => setTimeout(resolve, 80));
  window.Loca = Loca;
  return { AMap, Loca };
}
