// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Frosted's glass theme, icons and helpers, shared by every widget in the pack.
var FR = (function () {
  var root = document.documentElement;

  function rgb(hex, fallback) {
    var h = String(hex || fallback || '#0C101E').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) h = String(fallback || '0C101E').replace('#', '');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }

  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }

  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    var t = rgb(f.tint, '#0C101E');
    var ac = f.accent || '#6FE3FF';
    var a = rgb(ac, '#6FE3FF');
    var bHex = f.accentTo || '#8B7BFF';
    var b = rgb(bHex, '#8B7BFF');
    var rawOp = f.panelOpacity == null ? 55 : +f.panelOpacity;
    var op = rawOp > 1 ? rawOp / 100 : rawOp;
    op = Math.max(0.15, Math.min(0.95, isNaN(op) ? 0.55 : op));
    var rawGlow = f.edgeGlow == null ? 60 : +f.edgeGlow;
    var g = rawGlow > 1 ? rawGlow / 100 : rawGlow;
    g = Math.max(0, Math.min(1, isNaN(g) ? 0.6 : g));
    var blur = f.blur == null ? 24 : Math.max(0, Math.min(64, +f.blur || 0));
    var rawFs = f.textSize == null ? 100 : +f.textSize;
    var fs = rawFs > 4 ? rawFs / 100 : rawFs;
    fs = Math.max(0.7, Math.min(1.6, isNaN(fs) ? 1 : fs));

    set('--gl-tint', 'rgba(' + t.join(',') + ',' + op.toFixed(2) + ')');
    set('--gl-blur', blur + 'px');
    set('--gl-edge', 'rgba(255,255,255,' + (0.14 + 0.34 * g).toFixed(2) + ')');
    set('--gl-hi', (0.2 + 0.5 * g).toFixed(2));
    set('--gl-glow', '0 0 ' + Math.round(10 + 34 * g) + 'px rgba(' + a.join(',') + ',' + (0.38 * g).toFixed(2) + ')');
    set('--gl-grad', 'linear-gradient(135deg,' + ac + ',' + bHex + ')');
    set('--gl-accent', ac);
    set('--gl-accent-to', bHex);
    set('--gl-ci', (lum(a) + lum(b)) * 0.5 > 0.22 ? '#0A1020' : '#F7F9FC');
    set('--gl-fs', String(fs));
  }

  Kit.onFields(theme);

  var paths = {
    follow: '<circle cx="10" cy="8" r="4"/><path d="M3 20c0-4 3-6 7-6s7 2 7 6M19 6v6M16 9h6"/>',
    sub: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    paid: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.8c0-1 1-1.6 2.5-1.6s2.5.6 2.5 1.6-1 1.5-2.5 1.9-2.5.9-2.5 2 1 1.8 2.5 1.8 2.5-.7 2.5-1.8"/>',
    cheer: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>',
    raid: '<path d="M5 21V4M5 5h13l-2.5 4 2.5 4H5"/>',
    redeem: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v3M14 11v2M14 15v3"/>',
    mod: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    host: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6 6 0 0 0 0 9M16.5 7.5a6 6 0 0 1 0 9"/>',
    vip: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
    'wx-clear': '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
    'wx-partly': '<path d="M8.5 8.5a3.2 3.2 0 0 1 5.6-1M11 3v1.5M5.5 5.5l1 1M4 10h1.5"/><path d="M8 18a3.8 3.8 0 0 1-.5-7.5 5.4 5.4 0 0 1 10.4 1.4A3.5 3.5 0 0 1 17.5 18z"/>',
    'wx-cloud': '<path d="M7 17a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 17z"/>',
    'wx-fog': '<path d="M7 13.5a3.8 3.8 0 0 1-.5-7.5 5.5 5.5 0 0 1 10.8 1.3A3.5 3.5 0 0 1 17 13.5zM5 17h14M7 20.5h10"/>',
    'wx-rain': '<path d="M7 15a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 15zM9 18v2.5M13 18v2.5M17 18v2.5"/>',
    'wx-snow': '<path d="M7 15a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 15z"/><circle cx="9" cy="19" r=".8" fill="currentColor"/><circle cx="13" cy="20.5" r=".8" fill="currentColor"/><circle cx="17" cy="19" r=".8" fill="currentColor"/>',
    'wx-storm': '<path d="M7 14.5a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 14.5zM13 14.5l-2.5 4h3l-2 3.5"/>'
  };

  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }

  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return 'var(--n' + (h % 5 + 1) + ')';
  }

  function line(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'followed';
      case 'sub': return a ? 'subscribed, ' + a : 'subscribed';
      case 'paid': return a ? 'donated ' + a : 'donated';
      case 'cheer': return a ? 'cheered ' + a : 'cheered';
      case 'raid': return 'raided with ' + (e.kind && e.kind.viewers || 0);
      case 'redeem': return 'redeemed ' + (e.headline || e.text || 'a reward');
      default: return '';
    }
  }

  return { icon: icon, nameColour: nameColour, line: line };
})();

// Frosted weather: reads current conditions from Open-Meteo through Lightair's bridge.
var lastUrl = '';
var timer = null;
var state = null;

function describe(code) {
  var c = +code;
  if (c === 0) return ['wx-clear', 'Clear'];
  if (c === 1) return ['wx-partly', 'Mostly clear'];
  if (c === 2) return ['wx-partly', 'Partly cloudy'];
  if (c === 3) return ['wx-cloud', 'Overcast'];
  if (c === 45 || c === 48) return ['wx-fog', 'Foggy'];
  if (c >= 51 && c <= 55) return ['wx-rain', 'Drizzle'];
  if (c === 56 || c === 57) return ['wx-rain', 'Freezing drizzle'];
  if (c === 61 || c === 80) return ['wx-rain', 'Light rain'];
  if (c === 63 || c === 81) return ['wx-rain', 'Rain'];
  if (c === 65 || c === 82) return ['wx-rain', 'Heavy rain'];
  if (c === 66 || c === 67) return ['wx-rain', 'Freezing rain'];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['wx-snow', 'Snow'];
  if (c >= 95 && c <= 99) return ['wx-storm', 'Thunderstorm'];
  return ['wx-cloud', 'Cloudy'];
}

function draw() {
  var f = Kit.fields();
  var wx = state || Kit.get('wx', null);
  document.getElementById('place').textContent = f.place || '';
  if (!wx || wx.tempC == null) {
    document.getElementById('icon').innerHTML = FR.icon('wx-cloud');
    document.getElementById('temp').textContent = '--°';
    document.getElementById('cond').textContent = 'Unavailable';
    return;
  }
  var val = f.unit === 'F' ? (wx.tempC * 9 / 5 + 32) : wx.tempC;
  var d = describe(wx.code);
  document.getElementById('icon').innerHTML = FR.icon(d[0]);
  document.getElementById('temp').textContent = Math.round(val) + '°';
  document.getElementById('cond').textContent = d[1];
}

function poll() {
  var f = Kit.fields();
  var url = String(f.url || '').trim();
  if (!url || !window.lightair) return;
  lastUrl = url;
  lightair.fetch(url, function (res) {
    if (!res || !res.ok || !res.body) {
      draw();
      return;
    }
    try {
      var data = JSON.parse(res.body);
      var cur = data.current || data.current_weather || {};
      var temp = cur.temperature_2m != null ? +cur.temperature_2m : (cur.temperature != null ? +cur.temperature : null);
      var code = cur.weather_code != null ? +cur.weather_code : (cur.weathercode != null ? +cur.weathercode : 0);
      if (temp != null && !isNaN(temp)) {
        var isF = (data.current_units && data.current_units.temperature_2m === '°F') || /temperature_unit=fahrenheit/i.test(url);
        var tempC = isF ? (temp - 32) * 5 / 9 : temp;
        state = { tempC: tempC, code: code };
        Kit.put('wx', state);
      }
    } catch (e) {}
    draw();
  });
}

function schedule() {
  clearInterval(timer);
  var mins = Math.max(5, Math.min(120, +Kit.fields().refreshMinutes || 15));
  timer = setInterval(poll, mins * 60000);
}

Kit.onFields(function (f) {
  draw();
  var url = String(f.url || '').trim();
  if (url && url !== lastUrl) {
    poll();
    schedule();
  }
});
lightair.on('storage', draw);
lightair.on('load', function () {
  state = Kit.get('wx', null);
  draw();
  poll();
  schedule();
});
