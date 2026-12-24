const $ = (s) => document.querySelector(s),
  menu = $("select"),
  go = $("#go"),
  grant = $("#grant"),
  pack = $("#pack"),
  slow = $("#slow"),
  say = (t) => ($("#status").textContent = t);
let tab,
  options = [],
  current,
  busy = false;
const pause = (n) => new Promise((r) => setTimeout(r, n));
function scan() {
  const root = document.scrollingElement,
    list = [],
    frames = [];
  globalThis.captureNodes = [];
  for (const e of document.querySelectorAll("*")) {
    if (
      e !== root &&
      e.tagName !== "IFRAME" &&
      e.scrollWidth <= e.clientWidth + 2 &&
      e.scrollHeight <= e.clientHeight + 2
    )
      continue;
    const r = e.getBoundingClientRect(),
      s = getComputedStyle(e),
      main = e === root;
    if (s.visibility === "hidden" || r.width < 100 || r.height < 80) continue;
    if (
      !main &&
      (r.right < 0 ||
        r.bottom < 0 ||
        r.top >= innerHeight ||
        r.left >= innerWidth)
    )
      continue;
    const x = main ? 0 : r.left + e.clientLeft,
      y = main ? 0 : r.top + e.clientTop;
    const w = main ? document.documentElement.clientWidth : e.clientWidth,
      h = main ? document.documentElement.clientHeight : e.clientHeight;
    if (e.tagName === "IFRAME") {
      frames.push({ x, y, w, h, url: e.src });
      continue;
    }
    if (!main && !/auto|scroll|overlay/.test(s.overflowX + s.overflowY))
      continue;
    if (
      !main &&
      (Math.abs(r.width - e.offsetWidth) > 1 ||
        Math.abs(r.height - e.offsetHeight) > 1)
    )
      continue;
    list.push({
      x,
      y,
      w,
      h,
      W: Math.max(w, e.scrollWidth),
      H: Math.max(h, e.scrollHeight),
      i: captureNodes.push(e) - 1,
      name: main
        ? "整页"
        : e.id || String(e.className).split(" ")[0] || "滚动区",
    });
  }
  return {
    list,
    frames,
    url: location.href,
    vw: innerWidth,
    vh: innerHeight,
    d: devicePixelRatio,
  };
}
function move(i, x, y, op) {
  const e = globalThis.captureNodes?.[i];
  if (!e?.isConnected) throw Error("页面已更新，请重新打开插件");
  if (op === "restore") {
    if (globalThis.beforeShot) {
      e.scrollTo({ ...beforeShot, behavior: "instant" });
      globalThis.beforeShot = null;
    }
    return true;
  }
  if (op === "save") {
    globalThis.beforeShot = { left: e.scrollLeft, top: e.scrollTop };
    return true;
  }
  if (op === "check") return [e.scrollLeft, e.scrollTop];
  if (op === "read") return e.innerText?.slice(0, 2000000) || "";
  e.scrollTo({ left: x, top: y, behavior: "instant" });
  return [
    e.scrollLeft,
    e.scrollTop,
    e.scrollWidth,
    e.scrollHeight,
    devicePixelRatio,
  ];
}
async function call(op, x = 0, y = 0) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [current.frame] },
    func: move,
    args: [current.i, x, y, op],
  });
  if (res?.result == null) throw Error("画布已改变，请重新打开插件");
  return res.result;
}
function positions(total, size) {
  let a = [0],
    step = Math.max(1, Math.floor(size * 0.92));
  while (a.at(-1) < total - size)
    a.push(Math.min(total - size, a.at(-1) + step));
  return a;
}
async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const ax = "https://axure-file.lanhuapp.com/";
  const [outer] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: scan,
  });
  const board = outer.result.frames.find((f) => f.url.startsWith(ax));
  if (!board) throw Error("请打开产品页的 Axure 原型");
  if (board && !(await chrome.permissions.contains({ origins: [ax + "*"] }))) {
    $("strong").textContent = "需要原型页权限";
    $("small").textContent = "已找到蓝湖 Axure 画布";
    grant.hidden = false;
    grant.textContent = "允许读取 axure-file.lanhuapp.com";
    grant.onclick = async () => {
      if (await chrome.permissions.request({ origins: [ax + "*"] }))
        location.reload();
      else say("未授权，无法滚动原型。可再次点击授权。");
    };
    say("点击上方按钮，在 Chrome 中允许访问。若侧栏关闭，请重新点插件。");
    return;
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    func: scan,
  });
  const top = results.find((a) => !a.frameId).result;
  options = [];
  grant.hidden = true;
  function collect({ result: r, frameId: frame }, dx, dy, seen) {
    for (const item of r.list) {
      const { w, h, W, H } = item,
        x = dx + item.x,
        y = dy + item.y;
      if (x < -0.5 || y < -0.5 || x + w > top.vw + 0.5 || y + h > top.vh + 0.5)
        continue;
      options.push({
        axure: r.url.startsWith(ax),
        ...item,
        x,
        y,
        frame,
        top,
        cols: positions(W, w),
        rows: positions(H, h),
        score: w * h * (W > w || H > h ? 10 : 1) * (W > w && H > h ? 3 : 1),
      });
    }
    for (const f of r.frames) {
      const matches = results.filter(
        (a) =>
          a.result &&
          !seen.includes(a.frameId) &&
          (a.result.url === f.url ||
            (f.url.startsWith(ax) && a.result.url.startsWith(ax))) &&
          Math.abs(a.result.vw - f.w) < 2 &&
          Math.abs(a.result.vh - f.h) < 2,
      );
      if (matches.length === 1)
        collect(matches[0], dx + f.x, dy + f.y, [...seen, matches[0].frameId]);
      else if (
        !matches.length &&
        f.url.startsWith("https:") &&
        f.w > 300 &&
        f.h > 200 &&
        new URL(f.url).origin !== new URL(top.url).origin
      ) {
        const origin = new URL(f.url).origin;
        grant.hidden = false;
        grant.textContent = "允许读取内嵌页 " + origin;
        grant.onclick = async () => {
          if (await chrome.permissions.request({ origins: [origin + "/*"] }))
            location.reload();
        };
      }
    }
  }
  collect(
    results.find((a) => !a.frameId),
    0,
    0,
    [0],
  );
  if (board) {
    options = options.filter(
      (a) => a.axure && (a.cols.length > 1 || a.rows.length > 1),
    );
    if (!options.length)
      throw Error(
        "未读到可滚动原型，请刷新蓝湖后再试。内嵌页 " +
          board.w +
          "×" +
          board.h +
          "，已读取 " +
          results.length +
          " 个页面。",
      );
  }
  options.sort((a, b) => b.score - a.score);
  menu.replaceChildren(
    ...options.map(
      (a, i) =>
        new Option(
          (a.axure ? "蓝湖原型 · " : a.frame ? "内嵌 · " : "") +
            a.name.slice(0, 19) +
            "  " +
            a.W +
            " × " +
            a.H,
          i,
        ),
    ),
  );
  if (!options.length) throw Error("未找到可完整显示的滚动区域");
  render();
}
function render() {
  if (menu.selectedIndex < 0) return;
  current = options[menu.selectedIndex];
  const { W, H, cols, rows, top } = current,
    d = top.d;
  current.full = W * d <= 32000 && H * d <= 32000 && W * H * d * d <= 64000000;
  if (!current.full) pack.checked = true;
  pack.disabled = !current.full;
  $("strong").textContent = Math.round(W * d) + " × " + Math.round(H * d);
  $("small").textContent =
    cols.length +
    " 列 × " +
    rows.length +
    " 行 · 约 " +
    Math.ceil(cols.length * rows.length * (slow.checked ? 1.6 : 0.85)) +
    " 秒";
  if (cols.length * rows.length === 1) {
    go.disabled = true;
    go.textContent = "仅检测到一屏";
    say("请选择可滚动区域，或等待原型加载后重新打开插件。");
    return;
  }
  go.disabled = false;
  go.textContent = pack.checked ? "导出资料包 ZIP" : "导出完整 PNG";
  say(
    current.full
      ? "保持侧栏打开，请勿滚动或切换标签。关闭侧栏可中止。"
      : "画布过大，仅导出总览与高清分块。请保持侧栏打开。",
  );
  const c = $("canvas").getContext("2d"),
    s = Math.min(164 / W, 128 / H);
  c.clearRect(0, 0, 172, 136);
  rows.slice(0, 100).forEach((y, j) =>
    cols.slice(0, 100).forEach((x, i) => {
      c.fillStyle = i + j ? "#81aff7" : "#1557cf";
      c.fillRect(
        86 - (W * s) / 2 + x * s,
        68 - (H * s) / 2 + y * s,
        Math.max(1, ((cols[i + 1] ?? W) - x) * s - 3),
        Math.max(1, ((rows[j + 1] ?? H) - y) * s - 3),
      );
    }),
  );
}
menu.onchange = pack.onchange = slow.onchange = render;
// ZIP store, UTF-8 filenames
const table = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function archive() {
  const data = [],
    directory = [];
  let offset = 0;
  const u = (n) => [n & 255, (n >>> 8) & 255],
    v = (n) => [...u(n), ...u(n >>> 16)];
  return {
    async add(name, blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer()),
        file = new TextEncoder().encode(name);
      let crc = -1;
      for (const b of bytes) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
      const common = [
        ...u(20),
        ...u(2048),
        0,
        0,
        0,
        0,
        33,
        0,
        ...v(~crc),
        ...v(blob.size),
        ...v(blob.size),
        ...u(file.length),
        0,
        0,
      ];
      const head = new Uint8Array([...v(0x04034b50), ...common, ...file]);
      directory.push(
        new Uint8Array([
          ...v(0x02014b50),
          20,
          0,
          ...common,
          ...Array(10).fill(0),
          ...v(offset),
          ...file,
        ]),
      );
      data.push(head, blob);
      offset += head.length + blob.size;
      if (offset > 1000000000) throw Error("资料包超过 1 GB，请缩小原型后重试");
    },
    finish() {
      const dir = new Blob(directory),
        count = u(directory.length);
      return new Blob(
        [
          ...data,
          dir,
          new Uint8Array([
            ...v(0x06054b50),
            0,
            0,
            0,
            0,
            ...count,
            ...count,
            ...v(dir.size),
            ...v(offset),
            0,
            0,
          ]),
        ],
        { type: "application/zip" },
      );
    },
  };
}
function canvas(w, h) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const ctx = el.getContext("2d");
  if (!ctx) throw Error("画布分配失败，请缩小原型");
  return ctx;
}
const png = (c) =>
  new Promise((ok, no) =>
    c.canvas.toBlob((b) => (b ? ok(b) : no(Error("图片编码失败")))),
  );
async function shoot() {
  const { top, x, y, w, h, W, H, cols, rows, full } = current;
  const round = Math.round,
    d = top.d,
    zoom = Math.min(d, 1800 / Math.max(W, H));
  const big = full && canvas(round(W * d), round(H * d)),
    mini = canvas(Math.max(1, round(W * zoom)), Math.max(1, round(H * zoom)));
  const zip = archive(),
    tiles = [],
    total = rows.length * cols.length;
  if (total > 1500) throw Error("分块超过 1500，请缩小原型");
  await call("save");
  try {
    for (const Y of rows)
      for (const X of cols) {
        await checkpoint();
        say(
          "正在截图 " + (tiles.length + 1) + " / " + total + "，请保持侧栏打开",
        );
        const [a, b, width, height, scale] = await call("move", X, Y);
        if (
          Math.abs(X - a) > 1 ||
          Math.abs(Y - b) > 1 ||
          width > W + 1 ||
          height > H + 1 ||
          scale !== d
        )
          throw Error("画布尺寸或滚动位置变化，请待加载完成后重试");
        await pause(slow.checked ? 1450 : 650);
        const [left, up] = await call("check");
        if (Math.abs(left - a) > 1 || Math.abs(up - b) > 1)
          throw Error("滚动位置发生变化，请勿操作画布");
        const [active] = await chrome.tabs.query({
          active: true,
          windowId: tab.windowId,
        });
        if (active.id !== tab.id) throw Error("已切换页面，截图停止");
        const url = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: "png",
        });
        const img = await createImageBitmap(await (await fetch(url)).blob());
        if (
          Math.abs(img.width - top.vw * d) > 2 ||
          Math.abs(img.height - top.vh * d) > 2
        )
          throw Error("窗口尺寸变化，请重新打开插件");
        const sx = round(x * d),
          sy = round(y * d),
          sw = round(w * d),
          sh = round(h * d);
        if (big)
          big.drawImage(
            img,
            sx,
            sy,
            sw,
            sh,
            round(a * d),
            round(b * d),
            sw,
            sh,
          );
        mini.drawImage(
          img,
          sx,
          sy,
          sw,
          sh,
          round(a * zoom),
          round(b * zoom),
          round((a + w) * zoom) - round(a * zoom),
          round((b + h) * zoom) - round(b * zoom),
        );
        const name =
          "tiles/" + String(tiles.length + 1).padStart(4, "0") + ".png";
        if (pack.checked) {
          const tile = canvas(sw, sh);
          tile.drawImage(img, -sx, -sy);
          await zip.add(name, await png(tile));
          tile.canvas.width = 0;
        }
        img.close();
        tiles.push({
          name,
          x: round(a * d),
          y: round(b * d),
          width: sw,
          height: sh,
        });
      }
  } finally {
    await call("restore");
  }
  say("正在生成文件，请保持侧栏打开");
  const image = big && (await png(big));
  if (big) big.canvas.width = 0;
  if (pack.checked) {
    if (image) await zip.add("full.png", image);
    await zip.add("overview.png", await png(mini));
    await zip.add(
      "manifest.json",
      new Blob([
        JSON.stringify(
          { width: round(W * d), height: round(H * d), tiles },
          null,
          2,
        ),
      ]),
    );
    const t = await call("read").catch(() => "");
    await zip.add(
      "需求文字.md",
      new Blob([
        "# 页面文字（自动提取，未做 OCR）\n\n",
        t.trim() || "未提取到文字，请查看图片。",
      ]),
    );
  }
  if (image) await saveFile(versionDir, ["需求", task + ".png"], image);
  if (pack.checked)
    await saveFile(versionDir, ["需求", task + ".zip"], zip.finish());
  say("已保存到需求目录 · " + task);
}
addEventListener("pagehide", () => {
  if (busy && current) call("restore").catch(() => {});
});
