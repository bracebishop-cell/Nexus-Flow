const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const read = file => fs.readFileSync("custom_components/nexus_flow/" + file, "utf8");

(async () => {
  const setup = read("__init__.py");
  const [, prefix, name] = setup.match(/sidebar_icon="([^:]+):([^"]+)"/);
  assert.match(setup, /frontend\.add_extra_js_url\(hass, icon_url\)[\s\S]*panel_custom\.async_register_panel/);
  assert.match(setup, /frontend\.remove_extra_js_url\(hass, icon_url\)/);
  const window = { customIcons: { existing: {} } };
  const existing = window.customIcons.existing;
  const script = read("www/icon.js");
  for (let i = 0; i < 2; i++) vm.runInNewContext(script, { window });
  assert.equal(window.customIcons.existing, existing);
  const provider = window.customIcons[prefix];
  const icon = await provider.getIcon(name);
  assert.equal(icon.viewBox, "0 0 24 24");
  assert.ok(icon.path.startsWith("M"));
  assert.equal(await provider.getIcon("unknown"), undefined);

  let Panel, toggle, event;
  const frame = { style: {}, contentWindow: {
    location: { pathname: "/nexus_flow_static/index.html" },
    startNexus(_ws, menu) { toggle = menu; }
  }};
  vm.runInNewContext(read("www/panel.js"), {
    HTMLElement: class {
      style = {};
      replaceChildren() {}
      dispatchEvent(e) { event = e; }
    },
    customElements: { get() {}, define(tag, component) { Panel = component; } },
    document: { createElement: () => frame },
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, opts) { Object.assign(this, { type }, opts); } }
  });
  const panel = new Panel();
  panel.connectedCallback();
  frame.onload();
  toggle();
  assert.equal(event.type, "hass-toggle-menu");
  assert.ok(event.bubbles && event.composed);
  panel.disconnectedCallback();
})().catch(error => { console.error(error); process.exitCode = 1; });
