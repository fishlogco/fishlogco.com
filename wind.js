// The hero's wind map: a saved NOAA forecast drawn over the North Carolina
// coast. No dependencies, no network beyond coast.json.
//
// It is an example, not a live forecast, and the caption under it says so:
// somebody could otherwise plan a trip from it.
(function () {
  'use strict';

  var hero = document.querySelector('.hp-hero');
  var root = document.querySelector('.wind');
  if (!hero || !root || !window.fetch) return;

  var base = root.querySelector('.wind__base');
  var flow = root.querySelector('.wind__flow');
  var bar = hero.querySelector('.wind__bar');
  var range = hero.querySelector('.wind__range');
  var play = hero.querySelector('.wind__play');
  var timeText = hero.querySelector('.wind__time');
  var probe = hero.querySelector('.wind__probe');
  var bctx = base.getContext('2d');
  var fctx = flow.getContext('2d');
  if (!bctx || !fctx) return;

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var KT = 1.943844;
  var MPH = 2.236936;
  // Knots to colour. Darker than the app's own scale, so white type stays
  // readable on every part of it.
  var RAMP = [[0, 9, 34, 58], [7, 11, 58, 84], [13, 14, 92, 106], [19, 34, 116, 106], [25, 128, 112, 62], [31, 176, 92, 46], [40, 160, 52, 58]];
  var PLACES = [['Cape Hatteras', -75.53, 35.24], ['Cape Lookout', -76.53, 34.6], ['Cape Fear', -77.96, 33.85]];
  // An hour a second: long enough to see each sky on the phone.
  var LOOP_SECONDS = 72;

  var g = null;
  var wind = null;
  var land = null;
  var field = document.createElement('canvas');
  var view = { w: 0, h: 0, kx: 0, ky: 0, west: 0, north: 0 };
  var bits = [];
  var t = 0;
  var playing = !reduced;
  var onScreen = true;
  var frame = 0;
  var last = 0;
  var painted = 0;
  var pointer = null;

  function colour(kt) {
    for (var i = 1; i < RAMP.length; i++) {
      if (kt <= RAMP[i][0]) {
        var a = RAMP[i - 1];
        var b = RAMP[i];
        var f = (kt - a[0]) / (b[0] - a[0]);
        return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
      }
    }
    var z = RAMP[RAMP.length - 1];
    return [z[1], z[2], z[3]];
  }

  // Wind at a grid position (fractional column, row), blended over time.
  function sample(gx, gy, out) {
    var nx = g.nx;
    var ny = g.ny;
    var x = Math.max(0, Math.min(nx - 1.001, gx));
    var y = Math.max(0, Math.min(ny - 1.001, gy));
    var i = x | 0;
    var j = y | 0;
    var fx = x - i;
    var fy = y - j;
    var s = Math.min(g.times.length - 2, t | 0);
    var ft = t - s;
    var n = nx * ny;
    var u = 0;
    var v = 0;
    for (var k = 0; k < 2; k++) {
      var wt = k ? ft : 1 - ft;
      var o = (s + k) * 2 * n + j * nx + i;
      var a = (1 - fx) * (1 - fy) * wt;
      var b = fx * (1 - fy) * wt;
      var c = (1 - fx) * fy * wt;
      var d = fx * fy * wt;
      u += wind[o] * a + wind[o + 1] * b + wind[o + nx] * c + wind[o + nx + 1] * d;
      v += wind[o + n] * a + wind[o + n + 1] * b + wind[o + n + nx] * c + wind[o + n + nx + 1] * d;
    }
    out[0] = u * g.scale;
    out[1] = v * g.scale;
    return out;
  }

  function gridX(px) { return (view.west + px / view.kx - g.lon0) / g.step; }
  function gridY(py) { return (g.lat0 - (view.north - py / view.ky)) / g.step; }

  function size() {
    var w = root.clientWidth;
    var h = root.clientHeight;
    if (!w || !h) return;
    var wide = w > 960;
    // Put Cape Hatteras between the copy and the phone, and never show past
    // the edge of the saved data (6 degrees tall, 8 wide).
    view.w = w;
    view.h = h;
    view.kx = Math.max(w / (wide ? 4.9 : 2.7), (h / 5.7) * 0.82, w / 7.6);
    view.ky = view.kx / 0.82;
    view.west = Math.max(g.lon0, Math.min(g.lon0 + (g.nx - 1) * g.step - w / view.kx, -75.53 - (w * (w > 1500 ? 0.55 : wide ? 0.6 : 0.66)) / view.kx));
    var spanLat = h / view.ky;
    view.north = Math.min(g.lat0, Math.max(g.lat0 - (g.ny - 1) * g.step + spanLat, 35.24 + spanLat * (wide ? 0.42 : 0.36)));

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    base.width = w * dpr;
    base.height = h * dpr;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var fdpr = Math.min(dpr, 1.5);
    flow.width = w * fdpr;
    flow.height = h * fdpr;
    fctx.setTransform(fdpr, 0, 0, fdpr, 0, 0);

    land = new Path2D();
    g.land.forEach(function (ring) {
      var x = 0;
      var y = 0;
      for (var i = 0; i < ring.length; i += 2) {
        x += ring[i];
        y += ring[i + 1];
        var px = (x / 1000 - view.west) * view.kx;
        var py = (view.north - y / 1000) * view.ky;
        if (i) land.lineTo(px, py);
        else land.moveTo(px, py);
      }
      land.closePath();
    });

    var count = Math.round(Math.min(1500, Math.max(260, (w * h) / 760)));
    bits = [];
    for (var i = 0; i < count; i++) bits.push(spawn({}, true));
    paint();
    if (reduced) still();
  }

  function spawn(p, fresh) {
    p.x = Math.random() * view.w;
    p.y = Math.random() * view.h;
    p.life = 1.2 + Math.random() * 2.6;
    if (fresh) p.life *= Math.random();
    return p;
  }

  // Colour field, land, coastline and names.
  function paint() {
    var out = [0, 0];
    var fw = 64;
    var fh = Math.max(2, Math.round((fw * view.h) / view.w));
    field.width = fw;
    field.height = fh;
    var c = field.getContext('2d');
    var img = c.createImageData(fw, fh);
    for (var j = 0, k = 0; j < fh; j++) {
      for (var i = 0; i < fw; i++, k += 4) {
        sample(gridX(((i + 0.5) / fw) * view.w), gridY(((j + 0.5) / fh) * view.h), out);
        var rgb = colour(Math.sqrt(out[0] * out[0] + out[1] * out[1]) * KT);
        img.data[k] = rgb[0];
        img.data[k + 1] = rgb[1];
        img.data[k + 2] = rgb[2];
        img.data[k + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(field, 0, 0, view.w, view.h);
    bctx.fillStyle = 'rgba(5,19,31,0.74)';
    bctx.fill(land);
    bctx.strokeStyle = 'rgba(214,232,244,0.42)';
    bctx.lineWidth = 1;
    bctx.lineJoin = 'round';
    bctx.stroke(land);
    if (view.w > 960) {
      bctx.font = '500 12px Inter, sans-serif';
      bctx.fillStyle = 'rgba(238,245,250,0.78)';
      PLACES.forEach(function (p) {
        bctx.fillText(p[0], (p[1] - view.west) * view.kx + 10, (view.north - p[2]) * view.ky + 16);
      });
    }
  }

  // Where motion is unwelcome: the same streaks, drawn once and left alone.
  function still() {
    var out = [0, 0];
    fctx.clearRect(0, 0, view.w, view.h);
    fctx.strokeStyle = 'rgba(255,255,255,0.4)';
    fctx.lineWidth = 1.1;
    fctx.beginPath();
    for (var i = 0; i < bits.length; i++) {
      sample(gridX(bits[i].x), gridY(bits[i].y), out);
      fctx.moveTo(bits[i].x, bits[i].y);
      fctx.lineTo(bits[i].x + out[0] * 2.2, bits[i].y - out[1] * 2.2);
    }
    fctx.stroke();
  }

  // The phone shows the app as it looks at the map's hour. Sunrise and sunset
  // get longer than the app gives them, or they would pass in a second.
  var skies = Array.prototype.slice.call(hero.querySelectorAll('.phone__sky'));
  var skyNow = '';
  function setSky(ms) {
    var hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' }).format(new Date(ms)));
    var name = hour >= 5 && hour < 9 ? 'dawn' : hour >= 9 && hour < 16 ? 'day' : hour >= 16 && hour < 19 ? 'dusk' : 'night';
    if (name === skyNow) return;
    skyNow = name;
    skies.forEach(function (img) { img.classList.toggle('is-on', img.getAttribute('data-sky') === name); });
  }

  function label() {
    var ms = Date.parse(g.times[0]) + t * 3 * 3600000;
    setSky(ms);
    var text = new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', timeZone: 'America/New_York' }).format(new Date(ms));
    if (timeText.textContent !== text) {
      timeText.textContent = text;
      range.setAttribute('aria-valuetext', text);
    }
    if (document.activeElement !== range || playing) range.value = String(t);
  }

  var DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  function readProbe() {
    if (!pointer) return;
    var out = sample(gridX(pointer.x), gridY(pointer.y), [0, 0]);
    var mph = Math.round(Math.sqrt(out[0] * out[0] + out[1] * out[1]) * MPH);
    // Wind is named for where it comes from.
    var from = (Math.atan2(-out[0], -out[1]) * 180) / Math.PI;
    probe.textContent = mph + ' mph ' + DIRS[Math.round(((from + 360) % 360) / 22.5) % 16];
    probe.style.transform = 'translate(' + pointer.x.toFixed(0) + 'px,' + pointer.y.toFixed(0) + 'px)';
  }

  function tick(now) {
    frame = 0;
    if (!playing || !onScreen || document.hidden) return;
    var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    t += (dt * (g.times.length - 1)) / LOOP_SECONDS;
    if (t >= g.times.length - 1.001) t = 0;
    if (now - painted > 180) {
      painted = now;
      paint();
      label();
      readProbe();
    }

    fctx.globalCompositeOperation = 'destination-in';
    fctx.fillStyle = 'rgba(0,0,0,' + Math.pow(0.03, dt).toFixed(3) + ')';
    fctx.fillRect(0, 0, view.w, view.h);
    fctx.globalCompositeOperation = 'source-over';
    fctx.strokeStyle = 'rgba(255,255,255,0.62)';
    fctx.lineWidth = 1.15;
    fctx.beginPath();
    var out = [0, 0];
    var pace = dt * 7.5;
    for (var i = 0; i < bits.length; i++) {
      var p = bits[i];
      p.life -= dt;
      if (p.life <= 0 || p.x < -5 || p.y < -5 || p.x > view.w + 5 || p.y > view.h + 5) {
        spawn(p);
        // Some of the new ones start by the pointer, so the wind gathers there.
        if (pointer && i % 7 === 0) {
          p.x = pointer.x + (Math.random() - 0.5) * 170;
          p.y = pointer.y + (Math.random() - 0.5) * 170;
        }
        continue;
      }
      sample(gridX(p.x), gridY(p.y), out);
      var x = p.x + out[0] * pace;
      var y = p.y - out[1] * pace;
      fctx.moveTo(p.x, p.y);
      fctx.lineTo(x, y);
      p.x = x;
      p.y = y;
    }
    fctx.stroke();
    run();
  }

  function run() {
    if (!frame && playing && onScreen && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function setPlaying(on) {
    playing = on;
    last = 0;
    play.setAttribute('aria-label', on ? 'Pause the wind' : 'Play the wind');
    play.classList.toggle('is-paused', !on);
    run();
  }

  function start(doc) {
    g = doc;
    var raw = atob(g.wind);
    wind = new Int8Array(raw.length);
    for (var i = 0; i < raw.length; i++) wind[i] = (raw.charCodeAt(i) << 24) >> 24;
    range.max = String(g.times.length - 1.001);
    size();
    setPlaying(playing);
    label();
    bar.hidden = false;
    hero.classList.add('has-wind');
    skies.forEach(function (img) { img.src = img.getAttribute('data-src'); });

    play.addEventListener('click', function () { setPlaying(!playing); });
    range.addEventListener('input', function () {
      setPlaying(false);
      t = Number(range.value);
      paint();
      still();
      label();
      readProbe();
    });

    // Mouse only. A finger on the hero is nearly always scrolling, and the
    // reading would jump to each touch and stay there over the page.
    function point(e) {
      if (e.pointerType !== 'mouse') return;
      if (e.target.closest && e.target.closest('a, button, input, .phone')) {
        pointer = null;
        probe.hidden = true;
        return;
      }
      var r = root.getBoundingClientRect();
      pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      probe.hidden = false;
      probe.classList.toggle('is-left', pointer.x > view.w - 130);
      readProbe();
    }
    hero.addEventListener('pointermove', point);
    hero.addEventListener('pointerleave', function (e) {
      if (e.pointerType !== 'mouse') return;
      pointer = null;
      probe.hidden = true;
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
        last = 0;
        run();
      }).observe(hero);
    }
    document.addEventListener('visibilitychange', function () { last = 0; run(); });

    // A phone's address bar sliding away changes the height a little: ignore
    // it, or the map jumps while the visitor scrolls.
    var pending = 0;
    window.addEventListener('resize', function () {
      if (root.clientWidth === view.w && Math.abs(root.clientHeight - view.h) < 120) return;
      clearTimeout(pending);
      pending = setTimeout(size, 120);
    });
  }

  fetch(root.getAttribute('data-src'))
    .then(function (r) {
      if (!r.ok) throw new Error('coast.json ' + r.status);
      return r.json();
    })
    .then(start)
    .catch(function (e) {
      // The hero keeps its plain dark background and every link still works.
      if (window.console) console.warn('Wind map not shown:', e.message);
    });
})();
