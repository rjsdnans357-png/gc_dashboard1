(function () {
  'use strict';

  var COLORS = ['#2b7bba', '#f2a900', '#1b9e77', '#7b3fa0'];
  var SEL_COLOR = '#e11d1d';
  var K = CLUSTER_NAMES.length;

  var state = {
    weights: [25, 25, 25, 25],   // 슬라이더(미반영) 값
    applied: [25, 25, 25, 25],   // 마지막 "재계산"에 사용된 값
    total: 100,
    selected: new Set(),
    gu: '전체',
    sortKey: 'rank',
    sortDir: 1
  };

  var byId = {};
  STATIONS.forEach(function (s) { byId[s.id] = s; });

  // 군집별 일평균 내림차순 정렬 (선발 시 앞에서부터 가져감)
  var perCluster = [];
  for (var c = 0; c < K; c++) {
    perCluster.push(STATIONS.filter(function (s) { return s.c === c; })
      .sort(function (a, b) { return b.avg - a.avg; }));
  }

  function $(id) { return document.getElementById(id); }
  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
  function fmt(n, d) { return Number(n).toLocaleString('ko-KR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function pct(v) { return (v * 100).toFixed(1) + '%'; }

  // ---------- 선발 로직 ----------
  // 가중치 → 군집별 배정 수 (최대잔여법, 군집 크기 초과 시 다른 군집으로 이월)
  function computeQuotas(weights, total) {
    var sum = weights.reduce(function (a, b) { return a + b; }, 0);
    if (sum <= 0) return null;
    var raw = weights.map(function (w) { return total * w / sum; });
    var q = raw.map(Math.floor);
    var rest = total - q.reduce(function (a, b) { return a + b; }, 0);
    var order = raw.map(function (r, i) { return { i: i, f: r - Math.floor(r) }; })
      .sort(function (a, b) { return b.f - a.f; });
    for (var k = 0; k < rest; k++) q[order[k % K].i]++;
    // 군집 크기 한도 처리
    var over = 0;
    for (var c = 0; c < K; c++) {
      if (q[c] > perCluster[c].length) { over += q[c] - perCluster[c].length; q[c] = perCluster[c].length; }
    }
    while (over > 0) {
      var moved = false;
      for (var c2 = 0; c2 < K && over > 0; c2++) {
        if (weights[c2] > 0 && q[c2] < perCluster[c2].length) { q[c2]++; over--; moved = true; }
      }
      if (!moved) break;
    }
    return q;
  }

  function select(quotas) {
    var set = new Set();
    for (var c = 0; c < K; c++) {
      perCluster[c].slice(0, quotas[c]).forEach(function (s) { set.add(s.id); });
    }
    return set;
  }

  // ---------- 지도 ----------
  var map = L.map('map', { preferCanvas: true, zoomControl: true }).setView([37.5565, 126.97], 11);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  var markers = {};
  STATIONS.forEach(function (s) {
    var m = L.circleMarker([s.lat, s.lon], baseStyle(s));
    m.bindPopup(popupHtml(s));
    m.addTo(map);
    markers[s.id] = m;
  });

  function baseStyle(s) {
    return { radius: 3, color: COLORS[s.c], weight: 0, fillColor: COLORS[s.c], fillOpacity: 0.45 };
  }
  function selStyle(s) {
    return { radius: 8, color: SEL_COLOR, weight: 3.5, fillColor: COLORS[s.c], fillOpacity: 0.9, opacity: 1 };
  }
  function popupHtml(s) {
    return '<div class="popup"><b>' + esc(s.name) + '</b><br>' + esc(s.gu) + ' · ' +
      '<span style="color:' + COLORS[s.c] + '">●</span> ' + esc(CLUSTER_NAMES[s.c]) +
      '<table>' +
      '<tr><td>대여소번호</td><td>' + s.id + '</td></tr>' +
      '<tr><td>일평균 이용건수</td><td>' + fmt(s.avg, 2) + '</td></tr>' +
      '<tr><td>출근 / 퇴근 / 주말</td><td>' + pct(s.am) + ' / ' + pct(s.pm) + ' / ' + pct(s.we) + '</td></tr>' +
      '<tr><td>누적 이용건수</td><td>' + fmt(s.total) + '</td></tr>' +
      '<tr><td>거치대수</td><td>' + s.racks + '</td></tr>' +
      '</table></div>';
  }

  function renderMap() {
    var showOthers = $('showOthers').checked;
    STATIONS.forEach(function (s) {
      var m = markers[s.id];
      if (state.selected.has(s.id)) {
        if (!map.hasLayer(m)) m.addTo(map);
        m.setStyle(selStyle(s));
      } else if (showOthers) {
        if (!map.hasLayer(m)) m.addTo(map);
        m.setStyle(baseStyle(s));
      } else if (map.hasLayer(m)) {
        map.removeLayer(m);
      }
    });
    state.selected.forEach(function (id) { markers[id].bringToFront(); });
  }

  // ---------- 컨트롤 ----------
  function buildSliders() {
    var box = $('sliders');
    box.innerHTML = '';
    for (var c = 0; c < K; c++) {
      var div = document.createElement('div');
      div.className = 'slider-item';
      div.innerHTML =
        '<div class="head"><span class="chip" style="background:' + COLORS[c] + '"></span>' +
        esc(CLUSTER_NAMES[c]) + ' <span class="quota" id="quota' + c + '"></span></div>' +
        '<div style="display:flex;align-items:center;gap:8px">' +
        '<input type="range" min="0" max="100" step="5" value="' + state.weights[c] + '" id="w' + c + '" aria-label="' + esc(CLUSTER_NAMES[c]) + ' 가중치">' +
        '<span class="wval" id="wv' + c + '"></span></div>';
      box.appendChild(div);
      (function (idx) {
        $('w' + idx).addEventListener('input', function (e) {
          state.weights[idx] = Number(e.target.value);
          refreshPreview();
        });
      })(c);
    }
  }

  function refreshPreview() {
    var total = clampTotal();
    var sum = state.weights.reduce(function (a, b) { return a + b; }, 0);
    var q = computeQuotas(state.weights, total);
    for (var c = 0; c < K; c++) {
      $('wv' + c).textContent = sum > 0 ? (state.weights[c] / sum * 100).toFixed(0) + '%' : '-';
      $('quota' + c).textContent = q ? '→ ' + q[c] + '곳' : '';
      $('w' + c).value = state.weights[c];
    }
    var dirty = state.weights.join() !== state.applied.join() || total !== state.total;
    $('dirtyHint').hidden = !dirty;
    $('dirtyHint').textContent = sum <= 0 ? '가중치 합이 0입니다. 하나 이상 올려 주세요.' : '비중이 바뀌었어요. 재계산을 눌러야 지도에 반영돼요.';
    if (sum <= 0) $('dirtyHint').hidden = false;
  }

  function clampTotal() {
    var v = parseInt($('totalN').value, 10);
    if (!isFinite(v)) v = 100;
    return Math.max(K, Math.min(500, v));
  }

  function recalc() {
    var total = clampTotal();
    var q = computeQuotas(state.weights, total);
    if (!q) { refreshPreview(); return; }
    $('totalN').value = total;
    state.total = total;
    state.applied = state.weights.slice();
    state.selected = select(q);
    state.gu = '전체';
    refreshPreview();
    renderMap();
    renderSummary();
  }

  // ---------- 요약 ----------
  function selectedList() {
    return Array.from(state.selected).map(function (id) { return byId[id]; })
      .sort(function (a, b) { return b.avg - a.avg; });
  }

  function renderSummary() {
    var list = selectedList();
    list.forEach(function (s, i) { s.rank = i + 1; });
    var counts = [0, 0, 0, 0];
    var sumAvg = 0, sumTotal = 0;
    list.forEach(function (s) { counts[s.c]++; sumAvg += s.avg; sumTotal += s.total; });
    var allTotal = STATIONS.reduce(function (a, s) { return a + s.total; }, 0);

    var html = '<div class="kpi"><div class="label">선발 대여소</div><div class="value">' + list.length + '곳</div></div>';
    for (var c = 0; c < K; c++) {
      html += '<div class="kpi"><div class="label"><span class="chip" style="background:' + COLORS[c] + '"></span>' +
        esc(CLUSTER_NAMES[c]) + '</div><div class="value">' + counts[c] + '곳</div></div>';
    }
    html += '<div class="kpi"><div class="label">선발 평균 일평균</div><div class="value">' + fmt(list.length ? sumAvg / list.length : 0, 1) + '</div></div>';
    html += '<div class="kpi"><div class="label">전체 이용 중 비중</div><div class="value">' + pct(sumTotal / allTotal) + '</div></div>';
    $('kpis').innerHTML = html;

    // 구별 막대 (군집 색상으로 분할)
    var gu = {};
    list.forEach(function (s) {
      if (!gu[s.gu]) gu[s.gu] = { n: 0, c: [0, 0, 0, 0] };
      gu[s.gu].n++; gu[s.gu].c[s.c]++;
    });
    var names = Object.keys(gu).sort(function (a, b) { return gu[b].n - gu[a].n || a.localeCompare(b, 'ko'); });
    var max = names.length ? gu[names[0]].n : 1;
    $('guBars').innerHTML = names.map(function (g) {
      var segs = gu[g].c.map(function (n, ci) {
        return n ? '<span class="seg" title="' + esc(CLUSTER_NAMES[ci]) + ' ' + n + '곳" style="width:' + (n / max * 100) + '%;background:' + COLORS[ci] + '"></span>' : '';
      }).join('');
      return '<div class="gubar" data-gu="' + esc(g) + '" title="클릭하면 아래 표가 해당 구로 필터링돼요">' +
        '<span>' + esc(g) + '</span><span class="track">' + segs + '</span><span class="n">' + gu[g].n + '</span></div>';
    }).join('') || '<span class="hint">선발된 대여소가 없습니다.</span>';

    // 구 선택목록
    var sel = $('guSelect');
    var opts = ['<option value="전체">전체 (' + list.length + ')</option>'];
    names.slice().sort(function (a, b) { return a.localeCompare(b, 'ko'); }).forEach(function (g) {
      opts.push('<option value="' + esc(g) + '">' + esc(g) + ' (' + gu[g].n + ')</option>');
    });
    sel.innerHTML = opts.join('');
    sel.value = state.gu;
    renderTable();
    renderGuTable();
  }

  // 자치구별 현황표 (전체 대여소 수 / 선발 수 / 평균 이용건수)
  var guSort = { key: 'n', dir: -1 };

  function renderGuTable() {
    var g = {};
    STATIONS.forEach(function (s) {
      var o = g[s.gu] || (g[s.gu] = { gu: s.gu, n: 0, sumAll: 0, sel: 0, sumSel: 0 });
      o.n++; o.sumAll += s.avg;
      if (state.selected.has(s.id)) { o.sel++; o.sumSel += s.avg; }
    });
    var rows = Object.keys(g).map(function (k) {
      var o = g[k];
      o.avgAll = o.sumAll / o.n;
      o.avgSel = o.sel ? o.sumSel / o.sel : null;
      return o;
    });
    var key = guSort.key, dir = guSort.dir;
    rows.sort(function (a, b) {
      if (key === 'gu') return dir * a.gu.localeCompare(b.gu, 'ko');
      var x = a[key], y = b[key];
      if (x === null) return 1;
      if (y === null) return -1;
      return dir * (x - y) || a.gu.localeCompare(b.gu, 'ko');
    });
    $('guTable').querySelector('tbody').innerHTML = rows.map(function (o) {
      return '<tr><td>' + esc(o.gu) + '</td><td class="num">' + o.n + '</td><td class="num">' + o.sel +
        '</td><td class="num">' + fmt(o.avgAll, 1) + '</td><td class="num">' + (o.avgSel === null ? '-' : fmt(o.avgSel, 1)) + '</td></tr>';
    }).join('');
    var sumSel = 0, nSel = 0, sumAll = 0;
    rows.forEach(function (o) { sumSel += o.sumSel; nSel += o.sel; sumAll += o.sumAll; });
    $('guTable').querySelector('tfoot').innerHTML = '<tr><td>합계/전체 평균</td><td class="num">' + STATIONS.length +
      '</td><td class="num">' + nSel + '</td><td class="num">' + fmt(sumAll / STATIONS.length, 1) +
      '</td><td class="num">' + (nSel ? fmt(sumSel / nSel, 1) : '-') + '</td></tr>';
    Array.prototype.forEach.call(document.querySelectorAll('#guTable th'), function (th) {
      var on = th.getAttribute('data-k') === key;
      th.classList.toggle('sorted', on);
      th.setAttribute('data-dir', on ? (dir === 1 ? '▲' : '▼') : '');
    });
  }

  function renderTable() {
    var list = selectedList();
    list.forEach(function (s, i) { s.rank = i + 1; });
    if (state.gu !== '전체') list = list.filter(function (s) { return s.gu === state.gu; });
    var k = state.sortKey, d = state.sortDir;
    list.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (typeof x === 'string') return d * x.localeCompare(y, 'ko');
      return d * (x - y);
    });
    $('tableCount').textContent = list.length + '곳 표시 중';
    $('tbl').querySelector('tbody').innerHTML = list.map(function (s) {
      return '<tr data-id="' + s.id + '">' +
        '<td>' + s.rank + '</td>' +
        '<td>' + esc(s.name) + '</td>' +
        '<td>' + esc(s.gu) + '</td>' +
        '<td><span class="tag"><span class="chip" style="background:' + COLORS[s.c] + '"></span>' + esc(CLUSTER_NAMES[s.c]) + '</span></td>' +
        '<td class="num">' + fmt(s.avg, 2) + '</td>' +
        '<td class="num">' + pct(s.am) + '</td>' +
        '<td class="num">' + pct(s.pm) + '</td>' +
        '<td class="num">' + pct(s.we) + '</td>' +
        '<td class="num">' + fmt(s.total) + '</td>' +
        '<td class="num">' + s.racks + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#tbl th'), function (th) {
      var on = th.getAttribute('data-k') === k;
      th.classList.toggle('sorted', on);
      th.setAttribute('data-dir', on ? (d === 1 ? '▲' : '▼') : '');
    });
  }

  function downloadCsv() {
    var rows = [['순위', '대여소번호', '대여소명', '자치구', '군집', '일평균이용건수', '출근비중', '퇴근비중', '주말비중', '누적이용건수', '거치대수', '위도', '경도']];
    selectedList().forEach(function (s, i) {
      rows.push([i + 1, s.id, s.name, s.gu, CLUSTER_NAMES[s.c], s.avg, s.am, s.pm, s.we, s.total, s.racks, s.lat, s.lon]);
    });
    var csv = rows.map(function (r) {
      return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'selected_stations.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- 범례 ----------
  function buildLegend() {
    var html = '';
    for (var c = 0; c < K; c++) {
      html += '<div class="row"><span class="chip" style="background:' + COLORS[c] + '"></span>' + esc(CLUSTER_NAMES[c]) + '</div>';
    }
    html += '<div class="row"><span class="ring"></span>선발된 대여소</div>';
    $('legend').innerHTML = html;
  }

  // ---------- 이벤트 ----------
  $('btnRecalc').addEventListener('click', recalc);
  $('btnReset').addEventListener('click', function () {
    state.weights = [25, 25, 25, 25];
    $('totalN').value = 100;
    refreshPreview();
    recalc();
  });
  $('totalN').addEventListener('input', refreshPreview);
  $('showOthers').addEventListener('change', renderMap);
  $('btnCsv').addEventListener('click', downloadCsv);
  $('guSelect').addEventListener('change', function (e) { state.gu = e.target.value; renderTable(); });
  $('guBars').addEventListener('click', function (e) {
    var el = e.target.closest('.gubar');
    if (!el) return;
    state.gu = el.getAttribute('data-gu');
    $('guSelect').value = state.gu;
    renderTable();
    $('tbl').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  document.querySelector('#guTable thead').addEventListener('click', function (e) {
    var th = e.target.closest('th');
    if (!th) return;
    var k = th.getAttribute('data-k');
    if (guSort.key === k) guSort.dir *= -1;
    else { guSort.key = k; guSort.dir = k === 'gu' ? 1 : -1; }
    renderGuTable();
  });
  document.querySelector('#tbl thead').addEventListener('click', function (e) {
    var th = e.target.closest('th');
    if (!th) return;
    var k = th.getAttribute('data-k');
    if (state.sortKey === k) state.sortDir *= -1;
    else { state.sortKey = k; state.sortDir = (k === 'name' || k === 'gu' || k === 'rank') ? 1 : -1; }
    renderTable();
  });
  document.querySelector('#tbl tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (!tr) return;
    var s = byId[tr.getAttribute('data-id')];
    $('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.flyTo([s.lat, s.lon], 15, { duration: 0.8 });
    markers[s.id].openPopup();
  });

  // ---------- 시작 ----------
  $('totalStations').textContent = fmt(STATIONS.length);
  buildLegend();
  buildSliders();
  refreshPreview();
  recalc();
})();
