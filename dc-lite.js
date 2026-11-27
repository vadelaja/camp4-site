/*
 * dc-lite: the few template features the Camp4.dev landing page uses, as plain DOM.
 *
 *   {{a.b}}            text and attribute bindings (plain dotted paths; text is never parsed as HTML)
 *   ref="{{fooRef}}"   called with the element when it is in the page, with null when it leaves
 *   onClick="{{fn}}"   click handler, looked up when the click happens
 *   <sc-if value="{{cond}}">  its children are in the page only while cond is truthy
 *
 * A component extends DCLogic, keeps this.state, calls this.setState(partial | fn, cb), and returns
 * the bindings from renderVals(). Renders are batched to a microtask; componentDidMount runs after the
 * first render and componentDidUpdate after each later one.
 */
(function () {
  'use strict';
  var HOLE = /\{\{\s*([\w.]+)\s*\}\}/g;

  function get(vals, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    var parts = path.split('.'), v = vals;
    for (var i = 0; i < parts.length && v != null; i++) v = v[parts[i]];
    return v;
  }
  function fill(src, vals) {
    return src.replace(HOLE, function (_, p) { var v = get(vals, p); return v == null || v === false ? '' : String(v); });
  }
  function only(src) { var m = /^\s*\{\{\s*([\w.]+)\s*\}\}\s*$/.exec(src); return m ? m[1] : null; }

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (update, cb) {
    var patch = typeof update === 'function' ? update(this.state, this.props) : update;
    if (patch) this.state = Object.assign({}, this.state, patch);
    this.__view && this.__view.schedule(cb);
  };
  window.DCLogic = DCLogic;

  function View(root, tpl, comp) {
    this.comp = comp; this.binds = []; this.refs = []; this.ifs = []; this.pending = []; this.queued = false;
    var frag = tpl.content.cloneNode(true);
    this.walk(frag, null);
    root.appendChild(frag);
  }
  View.prototype.walk = function (node, owner) {
    var self = this;
    if (node.nodeType === 3) {
      if (node.nodeValue.indexOf('{{') >= 0) {
        var src = node.nodeValue;
        this.binds.push(function (v) { var t = fill(src, v); if (node.nodeValue !== t) node.nodeValue = t; });
      }
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    Array.prototype.slice.call(node.childNodes).forEach(function (c) { self.walk(c, owner); });
    if (node.nodeType !== 1) return;
    var el = node;
    if (el.localName === 'sc-if') return this.cond(el, owner);
    Array.prototype.slice.call(el.attributes).forEach(function (a) {
      if (a.value.indexOf('{{') < 0) return;
      var name = a.name, src = a.value, path = only(src);
      if (name === 'hint-placeholder-val') { el.removeAttribute(name); return; }
      if (name === 'ref' && path) { el.removeAttribute(name); self.refs.push({ el: el, path: path, owner: owner }); return; }
      if (/^on[a-z]+$/i.test(name) && path) {
        el.removeAttribute(name);
        el.addEventListener(name.slice(2).toLowerCase(), function (e) { var f = get(self.vals, path); if (typeof f === 'function') f(e); });
        return;
      }
      self.binds.push(function (v) { var t = fill(src, v); if (el.getAttribute(name) !== t) el.setAttribute(name, t); });
    });
  };
  View.prototype.cond = function (el, owner) {
    var anchor = document.createComment('sc-if'), kids = Array.prototype.slice.call(el.childNodes);
    var path = only(el.getAttribute('value') || '') || 'false';
    var c = { anchor: anchor, kids: kids, path: path, on: false, owner: owner };
    // refs and ifs found inside belong to this block: re-own them
    this.refs.forEach(function (r) { if (r.owner === owner && kids.some(function (k) { return k === r.el || k.contains(r.el); })) r.owner = c; });
    this.ifs.forEach(function (i) { if (i.owner === owner && kids.some(function (k) { return k.contains(i.anchor) || k === i.anchor; })) i.owner = c; });
    el.parentNode.replaceChild(anchor, el);
    kids.forEach(function (k) { if (k.parentNode) k.parentNode.removeChild(k); });
    this.ifs.push(c);
  };
  // Turning a block off also takes out any inner block that was showing (its children sit beside its
  // anchor, not inside the outer block's own children).
  View.prototype.hide = function (c) {
    c.on = false;
    this.ifs.forEach(function (i) {
      for (var o = i.owner; o; o = o.owner) if (o === c) { if (i.on) { i.on = false; i.kids.forEach(function (k) { if (k.parentNode) k.parentNode.removeChild(k); }); } break; }
    });
    c.kids.forEach(function (k) { if (k.parentNode) k.parentNode.removeChild(k); });
  };
  View.prototype.live = function (owner) {
    for (var o = owner; o; o = o.owner) if (!o.on) return false;
    return true;
  };
  View.prototype.render = function () {
    var self = this, v = this.vals = this.comp.renderVals();
    this.binds.forEach(function (b) { b(v); });
    // Outermost blocks first, so an inner block's anchor is back in place before it inserts. An inner
    // block whose anchor is still detached (its outer block is off) waits for a later render.
    if (!this.sorted) {
      var depth = function (c) { var d = 0; for (var o = c.owner; o; o = o.owner) d++; return d; };
      this.ifs.sort(function (x, y) { return depth(x) - depth(y); });
      this.sorted = true;
    }
    this.ifs.forEach(function (c) {
      var want = !!get(v, c.path);
      if (want === c.on) return;
      if (want && !c.anchor.parentNode) return;
      c.on = want;
      if (want) { var after = c.anchor; c.kids.forEach(function (k) { after.parentNode.insertBefore(k, after.nextSibling); after = k; }); }
      else self.hide(c);
    });
    this.refs.forEach(function (r) {
      var fn = get(v, r.path), el = self.live(r.owner) ? r.el : null;
      if (r.last === el && r.fn === fn) return;
      if (r.fn && r.fn !== fn && r.last) r.fn(null);
      r.last = el; r.fn = fn;
      if (typeof fn === 'function') fn(el);
    });
  };
  View.prototype.schedule = function (cb) {
    var self = this;
    if (cb) this.pending.push(cb);
    if (this.queued) return;
    this.queued = true;
    Promise.resolve().then(function () {
      self.queued = false;
      self.render();
      var cbs = self.pending; self.pending = [];
      if (self.comp.componentDidUpdate) self.comp.componentDidUpdate();
      cbs.forEach(function (f) { f(); });
    });
  };

  // The root may hold a hidden static copy of the page for crawlers that don't run scripts
  // (export.py writes it); the live page replaces it.
  window.dcMount = function (rootId, tplId, Component, props) {
    var root = document.getElementById(rootId);
    root.textContent = '';
    root.removeAttribute('data-static');
    var comp = new Component(props);
    var view = new View(root, document.getElementById(tplId), comp);
    comp.__view = view;
    view.render();
    if (comp.componentDidMount) comp.componentDidMount();
  };
})();
