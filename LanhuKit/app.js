let boards = [],
  selected = new Set(),
  paused = false,
  stopped = false,
  project = "",
  designURL = "",
  batch = "",
  journal = {},
  failure = "";
const progress = $("progress"),
  els = (s) => Array.from(document.querySelectorAll(s));
const params = (url) => new URLSearchParams(url.split("?")[1]);
const active = async () =>
  (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const key = () =>
  JSON.stringify([project, $("#version").value, $("#module").value]);
const picked = () => boards.filter((a) => selected.has(a.id));
function persist() {
  localStorage.setItem(
    "fields",
    JSON.stringify([$("#version").value, $("#module").value]),
  );
  if (project)
    localStorage.setItem(
      key(),
      JSON.stringify({
        boards,
        ids: [...selected],
        batch,
        journal: {
          ...journal,
          completed: Object.fromEntries(
            Object.keys(journal.completed || {}).map((id) => [id, true]),
          ),
        },
      }),
    );
}
const catalogKey = () => "catalog:" + project;
function catalog() {
  if (!project) return [];
  const cached = localStorage.getItem(catalogKey());
  if (cached !== null) return JSON.parse(cached);
  let best = [];
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith("[" + JSON.stringify(project) + ",")) continue;
    const list = JSON.parse(localStorage.getItem(k) || "{}").boards;
    if (list?.length > best.length) best = list;
  }
  if (best.length) localStorage.setItem(catalogKey(), JSON.stringify(best));
  return best;
}
function load() {
  const data = JSON.parse(localStorage.getItem(key()) || "{}");
  const saved = catalog();
  boards =
    localStorage.getItem(catalogKey()) !== null ? saved : data.boards || [];
  const selectedBefore = new Set(data.ids);
  for (const b of data.boards || [])
    if (selectedBefore.has(b.id) && !boards.some((x) => x.id === b.id))
      boards.push(b);
  $("#scanStatus").textContent = boards.length
    ? "已保存 " + boards.length + " 张画板，点击上方可刷新。"
    : "请展开左侧分组后读取。";
  $("#stageLink").hidden = !tab?.url?.includes("/project/detailDetach");
  selected = new Set(data.ids);
  batch = data.batch || "";
  journal = data.journal || {};
  $("#dest").textContent = [
    root?.name || "Version",
    $("#version").value,
    $("#module").value,
  ].filter(Boolean).join(" / ");
  renderGroups();
}
function renderGroups() {
  const previous = $("#group").value;
  $("#group").replaceChildren(
    ...["全部分组", ...new Set(boards.map((a) => a.group))].map(
      (s) => new Option(s, s),
    ),
  );
  if (boards.some((a) => a.group === previous)) $("#group").value = previous;
  draw();
}
async function sync() {
  if (busy) return;
  tab = await active();
  const u = tab.url || "",
    product = u.includes("/project/product?"),
    design = /\/project\/(stage|detailDetach)\?/.test(u);
  project = u.startsWith("https://lanhuapp.com/") ? params(u).get("pid") : "";
  $("#mode").textContent = product ? "产品" : design ? "设计" : "等待蓝湖";
  $("#product").hidden = !product || !project;
  $("#design").hidden = !design || !project;
  go.disabled = true;
  current = null;
  if (design && project) designURL = u;
  load();
  say(
    product
      ? "打开需求原型后检测画布。"
      : design
        ? "请展开左侧分组，读取设计稿。"
        : "请切换到蓝湖产品或设计页。",
  );
}
function cleanName(s) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}
function keyword(name) {
  const core = cleanName(name)
    .replace(/^(游戏面板|游戏|面板)/, "")
    .replace(/模式$/, "");
  return core.length >= 2 &&
    !["游戏", "面板", "画板", "模式", "备份", "设计", "页面", "活动"].includes(
      core,
    )
    ? core
    : "";
}
function relatedBoards(items) {
  const k = keyword($("#module").value),
    groups = new Set(items.map((a) => a.group));
  if (!$("#related").checked || !k || groups.size !== 1 || groups.has("未分组"))
    return [];
  return boards.filter(
    (a) =>
      groups.has(a.group) &&
      !selected.has(a.id) &&
      cleanName(a.name).includes(k),
  );
}
function filtered() {
  const query = $("#filter").value,
    term = ($("#related").checked && keyword(query)) || cleanName(query);
  return boards.filter(
    (a) =>
      ($("#group").selectedIndex <= 0 || a.group === $("#group").value) &&
      cleanName(a.name).includes(term),
  );
}
function suggestions() {
  const chosen = picked(),
    extras = relatedBoards(chosen);
  const neutral = boards.filter(
    (a) =>
      !selected.has(a.id) &&
      chosen.some((c) => c.group === a.group) &&
      /^(画板|未命名|artboard|frame)\d*$/i.test(cleanName(a.name)),
  );
  $("#hint").textContent =
    ($("#related").checked && keyword($("#module").value)
      ? "模块关键词「" +
        keyword($("#module").value) +
        "」，同组 HTML 待补选 " +
        extras.length +
        " 张。"
      : "") +
    (neutral.length
      ? " 同组有 " +
        neutral.length +
        " 张通用名称（" +
        neutral
          .slice(0, 3)
          .map((a) => a.name)
          .join("、") +
        "），请按缩略图核对。"
      : "");
}
function count() {
  suggestions();
  $("#count").textContent =
    "已选 " + selected.size + " 张 · 当前显示 " + filtered().length + " 张";
  persist();
}
function draw() {
  const list = $("#rows");
  list.replaceChildren();
  let drag;
  for (const a of filtered()) {
    const l = document.createElement("label"),
      box = document.createElement("input");
    box.type = "checkbox";
    box.checked = selected.has(a.id);
    l.append(box, document.createTextNode(a.name + " · " + a.id.slice(0, 5)));
    list.append(l);
    l.title = a.group + " / " + a.name;
    const change = (v) => {
      box.checked = v;
      v ? selected.add(a.id) : selected.delete(a.id);
      count();
      showWaiting();
    };
    box.onchange = () => change(box.checked);
    l.onmousedown = (e) => {
      if (e.button === 0 && e.target !== box) {
        e.preventDefault();
        drag = !box.checked;
        change(drag);
      }
    };
    l.onmouseenter = (e) => {
      if (e.buttons === 1 && drag !== undefined) change(drag);
    };
    l.onclick = (e) => {
      if (e.target !== box) e.preventDefault();
    };
  }
  document.onmouseup = () => (drag = undefined);
  count();
  showWaiting();
}
async function checkpoint() {
  while (paused && !stopped) await pause(200);
  if (stopped) throw Error("已停止");
  if ((await active()).id !== tab.id) throw Error("标签已切换，任务中止");
}
async function execute(op, arg, dds = false) {
  await checkpoint();
  let target = { tabId: tab.id };
  if (dds) {
    for (let i = 0; i < 50; i++) {
      const frames = await chrome.scripting.executeScript({
        target: { ...target, allFrames: true },
        func: () => {
          if (
            location.hostname !== "dds.lanhuapp.com" ||
            !innerWidth ||
            !innerHeight
          )
            return 0;
          if (
            document.querySelector(".page-box .page-imgbox")?.getClientRects()
              .length
          )
            return 3;
          if (document.body?.innerText.includes("框架选择")) return 2;
          return document.body?.innerText.includes("代码下载") ? 1 : 0;
        },
      });
      const f = frames
        .filter((x) => x.result > 0)
        .sort((a, b) => b.result - a.result)[0];
      if (f) {
        target.frameIds = [f.frameId];
        break;
      }
      await pause(300);
      await checkpoint();
    }
    if (!target.frameIds)
      throw Error("代码面板未加载，请从详情切换到代码后点继续");
  }
  const [r] = await chrome.scripting.executeScript({
    target,
    func: interact,
    args: [op, arg ?? null],
  });
  if (r?.result == null || r.result.error) {
    const error = Error(r?.result?.error || "蓝湖页面已变化");
    error.code = r?.result?.code;
    throw error;
  }
  return r.result;
}
async function detail(a) {
  await checkpoint();
  const q = params(designURL);
  const query = new URLSearchParams({
    tid: q.get("tid"),
    pid: project,
    project_id: project,
    image_id: a.id,
    fromEditor: "true",
    type: "image",
  });
  await chrome.tabs.update(tab.id, {
    url: "https://lanhuapp.com/web/#/item/project/detailDetach?" + query,
  });
  await pause(1200);
  for (let n = 0; n < 50; n++) {
    await checkpoint();
    const t = await active();
    if (t.status === "complete" && params(t.url).get("image_id") === a.id)
      return;
    await pause(300);
  }
  throw Error("无法打开设计详情");
}
function resetProjectTask() {
  // load() can recover old selections and boards from any saved task in this project.
  const prefix = "[" + JSON.stringify(project) + ",";
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(prefix)) localStorage.removeItem(k);
  }
  localStorage.removeItem(catalogKey());
  localStorage.removeItem("fields");
  for (const input of els("main input, footer input")) {
    if (input.type === "checkbox") input.checked = false;
    else input.value = "";
  }
  $("#group").selectedIndex = 0;
  $("#rows").scrollTop = 0;
  task = versionDir = undefined;
  progress.value = 0;
  $("#archiveStage").hidden = true;
  $("#archiveProgress").value = 0;
  $("#archiveLabel").textContent = "";
  current = null;
  options = [];
  menu.replaceChildren();
  go.disabled = true;
  go.textContent = "保存需求截图";
  pack.disabled = false;
  grant.hidden = true;
  $("#product strong").textContent = "打开产品原型";
  $("#product small").textContent = "在产品页点击插件图标后检测";
  const canvas = $("#product canvas");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  // Rebuild the panel now, even if reloading the page later fails.
  load();
}

async function refreshDesign({ reset = false } = {}) {
  await checkpoint();
  const currentTab = await active();
  const url = currentTab.url || "";
  if (
    !project ||
    !url.startsWith("https://lanhuapp.com/") ||
    params(url).get("pid") !== project ||
    !/\/project\/(stage|detailDetach)\?/.test(url)
  )
    throw Error("请在当前项目的蓝湖设计页刷新。");
  if (reset) resetProjectTask();
  const group = $("#group").value;
  const groups = [
    ...new Set([
      ...picked().map((board) => board.group),
      ...(!group || group === "全部分组" ? [] : [group]),
    ]),
  ];
  const status = $("#scanStatus");
  status.textContent = "正在刷新蓝湖网页并重新读取画板…";
  say(status.textContent);
  try {
    if (!url.includes("/project/stage?")) {
      const query = new URLSearchParams({
        pid: project,
        tid: params(url).get("tid"),
      });
      await chrome.tabs.update(tab.id, {
        url: "https://lanhuapp.com/web/#/item/project/stage?" + query,
      });
    }
    await chrome.tabs.reload(tab.id, { bypassCache: true });
    let refreshed;
    for (let attempt = 0; attempt < 40; attempt++) {
      await pause(attempt === 0 ? 600 : 350);
      await checkpoint();
      const live = await active();
      if (live.status !== "complete" || !live.url?.includes("/project/stage?"))
        continue;
      if (params(live.url).get("pid") !== project)
        throw Error("项目已切换，刷新停止。");
      tab = live;
      try {
        refreshed = await execute("refreshList", { groups });
        break;
      } catch (error) {
        if (
          !/还没加载|蓝湖页面已变化|Cannot access|frame.*removed/i.test(
            error.message,
          )
        )
          throw error;
      }
    }
    if (!refreshed) throw Error("蓝湖设计页加载超时，请稍后再刷新。");

    const oldSelection = picked();
    const byId = new Map(refreshed.boards.map((board) => [board.id, board]));
    const refreshedGroups = new Set(refreshed.refreshedGroups);
    // Only retry calls have previous boards and selections to merge.
    boards = boards
      .flatMap((board) => {
        if (byId.has(board.id)) {
          const newest = byId.get(board.id);
          byId.delete(board.id);
          return [newest];
        }
        return refreshedGroups.has(board.group) ? [] : [board];
      })
      .concat([...byId.values()]);
    const available = new Set(boards.map((board) => board.id));
    const removed = oldSelection.filter((board) => !available.has(board.id));
    selected = new Set([...selected].filter((id) => available.has(id)));
    designURL = tab.url;
    localStorage.setItem(catalogKey(), JSON.stringify(boards));
    $("#stageLink").hidden = true;
    renderGroups();
    status.textContent =
      (reset ? "已清空任务，重新读取 " : "网页和清单已刷新，更新 ") +
      refreshed.boards.length +
      " 张画板。" +
      (removed.length
        ? " 以下勾选已移除：" + removed.map((board) => board.name).join("、")
        : "");
    say(status.textContent);
    return removed;
  } catch (error) {
    status.textContent = error.message;
    throw error;
  }
}

function confirmOriginalFailure(board, error) {
  const dialog = $("#originalDialog");
  $("#originalProblem").textContent =
    board.name +
    " · " +
    error.message +
    "。画板可能已更新，或蓝湖暂时无法下载。";
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue), {
      once: true,
    });
    dialog.returnValue = "stop";
    dialog.showModal();
  });
}

async function downloadOriginal(board, path) {
  for (;;) {
    try {
      return await download("original", path, () => execute("original", board));
    } catch (error) {
      if (stopped || error.code !== "ORIGINAL_MENU") throw error;
      const decision = await confirmOriginalFailure(board, error);
      if (decision === "skip") throw error;
      if (decision !== "refresh") {
        stopped = true;
        throw Error("已停止，已归档的文件保留。");
      }
      try {
        const removed = await refreshDesign();
        if (removed.length) {
          stopped = true;
          throw Error($("#scanStatus").textContent + " 请核对勾选后再下载。");
        }
      } catch (refreshError) {
        stopped = true;
        throw refreshError;
      }
    }
  }
}

async function batchRun(review, retryMedia = false) {
  if (retryMedia) {
    await checkpoint();
    tab = await active();
    if (!batch || !Object.keys(journal.failed || {}).length)
      throw Error("当前批次没有待重试的整图或切图。");
    if (
      journal.signature !==
      picked()
        .map((board) => board.id)
        .join(",")
    )
      throw Error("请恢复当前批次的画板勾选，再重试失败项。");
    if (!tab.url.includes("/project/stage?") && (await refreshDesign()).length)
      throw Error("部分画板已移除，请先核对刷新后的清单。");
  }
  const items = picked();
  if (params((await active()).url || "").get("pid") !== project)
    throw Error("项目已切换，请重新识别标签");
  if (!items.length) throw Error("请先选择画板");
  if (!review && !tab.url.includes("/project/stage?"))
    throw Error("请先回到设计画布并展开分组");
  if (
    !review &&
    !retryMedia &&
    !["original", "slice", "html"].some((k) => $("#" + k).checked)
  )
    throw Error("请选择下载内容");
  if (
    !(await navigator.locks.request(
      "lanhu-download",
      { ifAvailable: true },
      (l) => !!l,
    ))
  )
    throw Error("另一个窗口正在下载");
  await prepare();
  await navigator.locks.request("lanhu-download", async () => {
    const signature = items.map((a) => a.id).join(",");
    const steps = review
      ? []
      : ["original", "slice"].filter((k) => retryMedia || $("#" + k).checked);
    const createsNewMedia =
      journal.mediaPublished &&
      steps.some((type) =>
        items.some((board) => !journal.completed?.[type + board.id]),
      );
    if (
      !batch ||
      (!review && (journal.signature !== signature || createsNewMedia))
    ) {
      batch = new Date().toISOString().replace(/\D/g, "").slice(0, 17);
      journal = {
        signature,
        items,
        completed: {},
        stagedMedia: true,
        project,
        batch,
        module: task,
      };
      persist();
    }
    const done = journal.completed;
    const parts = (a, i) => [
      "切图",
      task,
      ...(journal.stagedMedia ? ["待归档"] : []),
      batch,
      String(i + 1).padStart(2, "0") +
        "_" +
        a.name.replace(/[\\/:]/g, "_").slice(0, 55),
    ];
    const failed = (journal.failed ??= {});
    let index = 0;
    if (steps.length && !retryMedia) {
      journal.mediaExpected = [
        ...new Set([
          ...(journal.mediaExpected || []),
          ...steps.flatMap((type) => items.map((board) => type + board.id)),
        ]),
      ];
      persist();
    }
    progress.max = items.length * steps.length + 1;
    progress.value = 0;
    for (const type of steps)
      for (const [i, a] of items.entries()) {
        await checkpoint();
        const id = type + a.id;
        progress.value = ++index;
        if (done[id] || journal.waiting?.[id] || (retryMedia && !failed[id]))
          continue;
        say(
          (type === "original" ? "设计图" : "切图") +
            " " +
            (i + 1) +
            " / " +
            items.length +
            " · " +
            a.name,
        );
        try {
          const path = parts(
            journal.items?.[i]?.id === a.id ? journal.items[i] : a,
            i,
          );
          if (type === "original") {
            recordFile(id, await downloadOriginal(a, path));
          } else {
            await detail(a);
            path.push("@3x");
            recordFile(id, await download(type, path, () => execute(type, a)));
          }
          delete failed[id];
          persist();
        } catch (e) {
          failed[id] = a.name + " " + e.message;
          persist();
          if (stopped || /未收到|中断|标签|文件夹/.test(e.message)) throw e;
        }
      }
    if (!review) await finishMediaArchive();
    if (
      review ||
      (!retryMedia &&
        $("#html").checked &&
        !done.html &&
        !journal.waiting?.html)
    ) {
      say("匹配 HTML 画板，请保持当前标签打开");
      if (
        !review ||
        (review === "retry" && (await active()).url.includes("/project/stage?"))
      ) {
        await detail(items[0]);
        await execute("code", items[0]);
      } else if (review === "retry") {
        const frames = await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          func: () => location.hostname,
        });
        if (!frames.some((f) => f.result === "dds.lanhuapp.com")) {
          await detail(items[0]);
          await execute("code", items[0]);
        }
      }
      const latestItems = items.map(
        (item) => boards.find((board) => board.id === item.id) || item,
      );
      const extra = review === true ? [] : relatedBoards(latestItems);
      const match = await execute(
        review === true ? "review" : "match",
        [...latestItems, ...extra],
        true,
      );
      if (match.review || extra.length) {
        journal.reviewNeeded = true;
        persist();
        say(
          (extra.length
            ? "同组关联 " +
              extra.length +
              " 张：" +
              extra.map((a) => a.name).join("、") +
              "。请核对后确认导出。\n"
            : "") + (match.msg || ""),
        );
        return;
      }
      if (!match.ready) throw Error("未确认 HTML 画板");
      const htmlItems = match.names
        ? match.names.map((name) => ({ name }))
        : latestItems;
      const destination = ["HTML设计稿", task, batch];
      await checkpoint();
      journal.htmlNames = htmlItems.map((a) => a.name);
      persist();
      say("已核对 " + htmlItems.length + " 张画板，正在提交 HTML 导出");
      const result = await download("html", destination, () =>
        $("#manualSubmit").checked
          ? { manual: true }
          : execute("submit", htmlItems, true),
      );
      if (result.review) {
        journal.reviewNeeded = true;
        persist();
        say(result.msg);
        return;
      }
      journal.reviewNeeded = false;
      if (journal.waiting) delete journal.waiting.html;
      recordFile("html", result);
      persist();
    }
    const errors = Object.values(failed);
    progress.value = progress.max;
    await saveBatchIndex();
    if (showWaiting()) {
      say("下载阶段已结束。请处理待归档原包。");
    } else if (errors.length) {
      say("可单独重试失败的整图和切图。切图目录会在本批补齐后更新。");
    } else {
      say(
        "归档完成 · " +
          task +
          "，共 " +
          items.length +
          " 张画板。已保存到版本目录。",
      );
    }
  });
}
async function finishMediaArchive() {
  const expected = journal.mediaExpected;
  if (!expected?.length || journal.mediaPublished) return;
  if (
    expected.some(
      (id) =>
        !journal.completed?.[id] ||
        journal.waiting?.[id] ||
        journal.failed?.[id],
    )
  )
    return;
  const published = await navigator.locks.request("lanhu-media-archive", () =>
    publishMediaArchive(batch, journal.stagedMedia),
  );
  if (!published) return;
  const source =
    ["切图", task, ...(journal.stagedMedia ? ["待归档"] : []), batch].join(
      "/",
    ) + "/";
  for (const [id, value] of Object.entries(journal.completed)) {
    if (!Array.isArray(value)) continue;
    journal.completed[id] = value.map((path) =>
      path.startsWith(source)
        ? ["切图", task, "当前", path.slice(source.length)].join("/")
        : path,
    );
  }
  journal.mediaPublished = true;
  persist();
}
async function saveBatchIndex() {
  await saveFile(
    versionDir,
    ["需求", task + "_" + batch + "_索引.json"],
    JSON.stringify(
      { ...journal, errors: Object.values(journal.failed || {}) },
      null,
      2,
    ),
  );
}
function recordFile(id, result) {
  if (result.pendingFile) (journal.waiting ??= {})[id] = result;
  else journal.completed[id] = result;
}
function showWaiting() {
  const n = Object.keys(journal.waiting || {}).length;
  $("#pendingBox").hidden = !n || busy;
  const failures = Object.entries(journal.failed || {});
  $("#failureBox").hidden = busy || !failures.length;
  $("#failureCount").textContent =
    "整图失败 " +
    failures.filter(([id]) => id.startsWith("original")).length +
    " 张 · 切图失败 " +
    failures.filter(([id]) => id.startsWith("slice")).length +
    " 张";
  $("#failureList").replaceChildren(
    ...failures.map(([, message]) => {
      const item = document.createElement("li");
      item.textContent = message;
      return item;
    }),
  );
  $("#waiting").textContent =
    n +
    " 个原包待归档 · " +
    (Object.values(journal.waiting || {})[0]?.location || "LanhuInbox");
  return n;
}
$("#reveal").onclick = () =>
  chrome.downloads.show(Object.values(journal.waiting)[0].downloadId);
$("#pickFiles").onclick = async () => {
  if (busy) return;
  try {
    const handles = await showOpenFilePicker({
      startIn: inbox || "downloads",
      multiple: true,
      types: [
        {
          description: "蓝湖 ZIP 或图片",
          accept: {
            "application/zip": [".zip"],
            "image/png": [".png"],
            "image/jpeg": [".jpg", ".jpeg"],
            "image/webp": [".webp"],
          },
        },
      ],
    });
    await importFiles(await Promise.all(handles.map((h) => h.getFile())));
  } catch (e) {
    if (e.name !== "AbortError") say(e.message);
  }
};
$("#many").onchange = () => importFiles($("#many").files);
async function importFiles(chosen) {
  if (busy || !chosen.length) return;
  busy = true;
  $("main").inert = true;
  showWaiting();
  try {
    await archivePending(chosen);
  } catch (e) {
    say(e.message);
  } finally {
    busy = false;
    $("main").inert = false;
    showWaiting();
  }
}
async function archivePending(chosen) {
  const files = new Map(Array.from(chosen, (file) => [file.name, file]));
  await prepare();
  let count = 0;
  for (const [id, entry] of Object.entries(journal.waiting || {})) {
    const file = files.get(entry.pendingFile);
    if (!file) continue;
    journal.completed[id] = await unpack(file, entry.parts, entry.type);
    delete journal.waiting[id];
    if (journal.failed) delete journal.failed[id];
    persist();
    count++;
  }
  if (count) {
    await finishMediaArchive();
    say("文件已写入，正在保存归档记录…");
    await saveBatchIndex();
  }
  const remaining = showWaiting();
  say(
    count
      ? "已归档 " +
          count +
          " 个原包。" +
          (remaining ? "还有 " + remaining + " 个待归档。" : "")
      : "未找到本批次的原包，请点「显示原包」核对文件位置和名称。",
  );
}

let restarting = false;
$("#restart").onclick = () => {
  if (!busy || restarting) return;
  restarting = true;
  stopped = true;
  paused = false;
  $("#restart").hidden = true;
  say("正在结束上一次等待…");
};
function bind(id, fn) {
  $("#" + id).onclick = async () => {
    if (busy) return;
    busy = true;
    showWaiting();
    paused = stopped = false;
    $("main").inert = true;
    $("#stop").hidden = $("#hold").hidden = false;
    try {
      await fn();
    } catch (e) {
      say(e.message);
    } finally {
      $("main").inert = false;
      busy = false;
      showWaiting();
      $("#stop").hidden = $("#hold").hidden = true;
      $("#hold").textContent = "暂停";
      if (restarting) {
        restarting = false;
        await $("#retryHtml").onclick();
      }
    }
  };
}
$("#hold").onclick = () => {
  paused = !paused;
  $("#hold").textContent = paused ? "继续" : "暂停";
};
$("#stop").onclick = () => {
  stopped = true;
  say("正在停止，已下载的文件将保留");
};
function folders() {
  $("#root").textContent = root
    ? "Version 目录 · " + root.name
    : "选择项目的 Version 文件夹";
  $("#inbox").textContent = inbox
    ? "中转目录 · " + inbox.name
    : "可选 · 开启自动归档";
  $("#setup").open = !root;
}
async function ensureInbox(force = false) {
  if (!force && inbox) {
    try {
      if ((await inbox.requestPermission({ mode: "read" })) === "granted") {
        await inbox.values().next();
        return;
      }
    } catch {}
  }
  $("#setup").open = true;
  $("#setup").scrollIntoView({ block: "start" });
  say(
    "请选择 Chrome 下载目录中的 LanhuInbox 文件夹本身。若还没有，请先点创建。",
  );
  let h;
  try {
    h = await showDirectoryPicker({
      id: "inbox",
      mode: "read",
      startIn: "downloads",
    });
    if (h.name !== "LanhuInbox") {
      try {
        h = await h.getDirectoryHandle("LanhuInbox");
      } catch {
        throw Error(
          "所选目录没有 LanhuInbox。可以直接点下载并归档，完成后批量选文件。",
        );
      }
    }
    await h.values().next();
  } catch (e) {
    if (e.name === "AbortError")
      throw Error("已取消自动归档。可以直接下载，完成后批量选文件。");
    if (e.name === "SecurityError" || e.name === "NotAllowedError")
      throw Error("请点击上方「连接 LanhuInbox」并允许读取，再继续下载。");
    throw e;
  }
  await folder("inbox", h);
  inbox = h;
  folders();
  say("已连接 LanhuInbox，画板选择已保留。");
}
async function connectInboxAndArchive() {
  await ensureInbox();
  const pending = Object.values(journal.waiting || {});
  if (!pending.length)
    return say("已连接 LanhuInbox，后续下载会自动尝试归档。");
  const files = await Promise.all(
    pending.map((entry) => readInboxFile(entry.pendingFile, entry.location)),
  );
  await archivePending(files.filter(Boolean));
}
bind("inbox", connectInboxAndArchive);
bind("archiveInbox", connectInboxAndArchive);
bind("root", async () => {
  const h = await showDirectoryPicker({
    id: "root",
    mode: "readwrite",
    startIn: "documents",
  });
  root = h;
  batch = "";
  journal = {};
  persist();
  await folder("root", h);
  folders();
  load();
  say("已选择 " + h.name + "。可以直接开始下载。");
});
bind("seed", async () => {
  const id = await chrome.downloads.download({
    url: "data:text/plain;charset=utf-8,LanhuKit",
    filename: "LanhuInbox/LanhuKit.txt",
    saveAs: false,
  });
  for (let i = 0; i < 60; i++) {
    const [file] = await chrome.downloads.search({ id });
    if (file?.state === "interrupted")
      throw Error("创建失败，请在下载目录新建 LanhuInbox。");
    if (file?.state === "complete") {
      $("#setup").open = true;
      chrome.downloads.show(id);
      say(
        "已创建。点连接并选择文件夹：" +
          file.filename.slice(0, file.filename.lastIndexOf("/")),
      );
      return;
    }
    await pause(250);
  }
  say("请检查 Chrome 保存对话框，完成后点击连接。");
});
$("#connect").onclick = sync;
bind("detect", async () => {
  go.disabled = true;
  current = null;
  await init();
});
bind("go", async () => {
  if (
    !(await active()).url?.includes("/project/product?") ||
    !current ||
    !current.axure
  )
    throw Error("请先检测需求画布");
  await prepare();
  await checkpoint();
  await shoot();
});
bind("stageLink", async () => {
  const t = await active();
  if (!project || params(t.url).get("pid") !== project) return;
  const q = new URLSearchParams({
    pid: project,
    tid: params(t.url).get("tid"),
  });
  await chrome.tabs.create({
    url: "https://lanhuapp.com/web/#/item/project/stage?" + q,
  });
  setTimeout(sync, 300);
});
bind("scan", async () => {
  const status = $("#scanStatus");
  status.textContent = "正在读取蓝湖分组…";
  try {
    tab = await active();
    if (!project || params(tab.url).get("pid") !== project)
      throw Error("项目已切换，请重新识别当前标签。");
    const stage = tab.url.includes("/project/stage?");
    $("#stageLink").hidden = stage;
    let result = await execute("list");
    if (!result.length && !stage) {
      const others = await chrome.tabs.query({
        currentWindow: true,
        url: "https://lanhuapp.com/*",
      });
      for (const other of others) {
        if (
          !other.url?.includes("/project/stage?") ||
          params(other.url).get("pid") !== project
        )
          continue;
        const [r] = await chrome.scripting.executeScript({
          target: { tabId: other.id },
          func: interact,
          args: ["list", null],
        });
        if (r.result?.length) {
          result = r.result;
          break;
        }
      }
    }
    if (!result.length) {
      if (!stage && boards.length) {
        status.textContent =
          "详情页未展开目录，已保留 " +
          boards.length +
          " 张画板。可打开设计画布刷新。";
        say(status.textContent);
        return;
      }
      throw Error(
        stage
          ? "没有读到画板。请显示蓝湖左侧目录，展开版本分组后重试。"
          : "请点下方打开设计画布，展开版本分组。",
      );
    }
    const fresh = Array.from(new Map(result.map((a) => [a.id, a])).values());
    localStorage.setItem(catalogKey(), JSON.stringify(fresh));
    boards = [
      ...fresh,
      ...picked().filter((a) => !fresh.some((b) => a.id === b.id)),
    ];
    persist();
    load();
    const chosen = fresh.find((a) => a.activeGroup)?.group;
    if (chosen) {
      $("#group").value = chosen;
      draw();
      status.textContent =
        chosen +
        " · 共 " +
        fresh.filter((a) => a.group === chosen).length +
        " 张，当前显示 " +
        filtered().length +
        " 张";
      say(status.textContent);
      return;
    }
    status.textContent =
      "已读取 " +
      new Set(fresh.map((a) => a.group)).size +
      " 个分组，" +
      fresh.length +
      " 张画板。" +
      (!filtered().length ? "当前筛选无结果，请清空搜索。" : "");
    say(status.textContent);
  } catch (e) {
    status.textContent = e.message;
    throw e;
  }
});
$("#all").onclick = () => {
  filtered().forEach((a) => selected.add(a.id));
  draw();
};
$("#none").onclick = () => {
  selected.clear();
  draw();
};
$("#related").onchange = draw;
$("#group").onchange = $("#filter").oninput = draw;
$("#version").onchange = $("#module").onchange = load;
bind("refreshDesign", () => refreshDesign({ reset: true }));
bind("retryMedia", () => batchRun(false, true));
bind("start", () => batchRun(false));
bind("retryHtml", () => batchRun("retry"));
bind("review", () => batchRun(true));
$("#fresh").onclick = () => {
  batch = "";
  journal = {};
  persist();
  showWaiting();
  say("下次下载将创建新批次，旧文件保留。");
};
chrome.tabs.onActivated.addListener(() => sync());
chrome.tabs.onUpdated.addListener((id, c) => {
  if (id === tab?.id && (c.url || c.status === "complete")) sync();
});
async function boot() {
  const [v, m] = JSON.parse(localStorage.fields || '["",""]');
  // Reopening an empty saved task must not recheck the default export options.
  if (localStorage.fields && !v && !m)
    for (const input of els('main input[type="checkbox"]')) input.checked = false;
  $("#version").value = v;
  $("#module").value = m;
  root = await folder("root");
  inbox = await folder("inbox");
  folders();
  await sync();
}
boot().catch((e) => say(e.message));

bind("importHtml", async () => {
  if (!batch || !journal.signature) throw Error("请先切回原项目、版本和模块");

  const [handle] = await showOpenFilePicker({
    startIn: inbox || "downloads",
    types: [
      {
        description: "本次蓝湖 HTML 压缩包",
        accept: { "application/zip": [".zip"] },
      },
    ],
  });
  const file = await handle.getFile();
  await prepare();
  const dest = ["HTML设计稿", task, batch];
  const paths = await unpack(file, dest, "html");
  journal.completed.html = paths;
  if (journal.waiting) delete journal.waiting.html;
  journal.reviewNeeded = false;
  persist();
  await saveFile(
    versionDir,
    ["需求", task + "_" + batch + "_索引.json"],
    JSON.stringify(journal, null, 2),
  );
  say(
    "已导入 " +
      paths.filter((p) => /\.html?$/i.test(p)).length +
      " 个 HTML 文件。",
  );
});
