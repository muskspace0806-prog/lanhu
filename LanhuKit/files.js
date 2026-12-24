let root, inbox, versionDir, task;
const db = new Promise((resolve, reject) => {
  const r = indexedDB.open("LanhuKit", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("folders");
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
async function folder(key, value) {
  const store = (await db)
    .transaction("folders", "readwrite")
    .objectStore("folders");
  const req = value ? store.put(value, key) : store.get(key);
  return new Promise((ok, no) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
function valid(s) {
  if (
    !s ||
    s === "." ||
    s === ".." ||
    /[\\/:\x00-\x1f]/.test(s) ||
    s.startsWith(".")
  )
    throw Error("目录或文件名无效：" + s);
  return s;
}
async function directory(parent, parts) {
  for (const part of parts)
    parent = await parent.getDirectoryHandle(valid(part), { create: true });
  return parent;
}
async function saveFile(parent, parts, data) {
  const name = valid(parts.at(-1)),
    dir = await directory(parent, parts.slice(0, -1));
  let filename = name;
  for (let i = 2; ; i++) {
    try {
      await dir.getFileHandle(filename);
    } catch (e) {
      if (e.name === "NotFoundError") break;
      throw e;
    }
    filename = name.replace(/(\.[^.]+)?$/, (m) => " (" + i + ")" + m);
  }
  const handle = await dir.getFileHandle(filename, { create: true }),
    out = await handle.createWritable();
  await out.write(data);
  await out.close();
  return [...parts.slice(0, -1), filename].join("/");
}
async function prepare() {
  if (!root) throw Error("请先选择项目的 Version 文件夹");
  const access = { mode: "readwrite" };
  if (
    (await root.queryPermission?.(access)) !== "granted" &&
    (await root.requestPermission(access)) !== "granted"
  )
    throw Error("需要 Version 目录写入权限");
  task = valid($("#module").value.trim());
  versionDir = await directory(root, [valid($("#version").value.trim())]);
  for (const d of ["需求", "切图", "HTML设计稿", "版本总结", "流程图"])
    await directory(versionDir, [d]);
}
async function readInboxFile(name, location) {
  if (!inbox || (location && location !== "LanhuInbox")) return null;
  try {
    if ((await inbox.queryPermission({ mode: "read" })) !== "granted")
      return null;
    return await (await inbox.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

function archiveProgress(message, completed, total) {
  $("#archiveStage").hidden = false;
  const bar = $("#archiveProgress");
  if (total) {
    bar.max = total;
    bar.value = completed;
  } else {
    bar.removeAttribute("value");
  }
  const label = $("#archiveLabel");
  const text = total
    ? message + " · " + completed + " / " + total + " 项"
    : message;
  if (label.textContent !== text) label.textContent = text;
}

async function unpack(file, parts, type) {
  archiveProgress("正在读取原包");
  try {
    return await unpackArchive(file, parts, type);
  } finally {
    $("#archiveStage").hidden = true;
  }
}

async function unpackArchive(file, parts, type) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (data[0] !== 80 || data[1] !== 75) {
    const ext = file.name.split(".").pop().toLowerCase();
    if (
      type === "html" ||
      (type === "slice" && /@[12]x\.png$/i.test(file.name)) ||
      !["png", "jpeg", "jpg", "webp"].includes(ext)
    )
      throw Error("下载结果不是预期的图片或 ZIP");
    archiveProgress("正在写入图片", 0, 1);
    return [
      await saveFile(
        versionDir,
        [
          ...parts,
          type === "original"
            ? "设计图." + ext
            : file.name.replace(/^[0-9a-f-]{36}-/i, ""),
        ],
        file,
      ),
    ];
  }
  archiveProgress("正在解压并检查 ZIP");
  await pause(40);
  let size = 0,
    count = 0;
  const files = fflate.unzipSync(data, {
    filter: (e) => {
      if (
        e.name.endsWith("/") ||
        e.name.startsWith("__MACOSX/") ||
        e.name.endsWith(".DS_Store")
      )
        return false;
      e.name.split("/").forEach(valid);
      if ((size += e.originalSize) > 800000000 || ++count > 12000)
        throw Error("压缩包过大，请分批导出");
      return true;
    },
  });
  const paths = Object.keys(files);
  if (type === "html" && paths.some((x) => /\.(vue|jsx|tsx)$/i.test(x)))
    throw Error("收到的是框架工程，已阻止归档。请点重新导出 HTML。");
  if (
    !paths.length ||
    (type === "html" && !paths.some((x) => /\.html?$/i.test(x)))
  )
    throw Error("压缩包为空或缺少 HTML");
  if (type === "slice" && paths.some((x) => /@[12]x\.png$/i.test(x)))
    throw Error("蓝湖返回了其他倍率，请检查原包");
  if (type === "html" && parts.length === 3)
    return navigator.locks.request("lanhu-html-archive", () =>
      replaceHtml(parts, files),
    );
  const result = [];
  for (const path of paths) {
    archiveProgress("正在归档文件", result.length, paths.length);
    result.push(
      await saveFile(versionDir, [...parts, ...path.split("/")], files[path]),
    );
  }
  return result;
}
async function buildingHtml() {
  try {
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => {
        if (!["dds.lanhuapp.com", "lanhuapp.com"].includes(location.hostname))
          return false;
        return /下载包构建中|下载包生成中|正在打包|正在构建下载包|请勿关闭和离开页面/.test(
          document.body?.innerText || "",
        );
      },
    });
    return frames.some((f) => f.result === true);
  } catch {
    return false;
  }
}
async function download(type, parts, trigger) {
  const id = crypto.randomUUID(),
    types = type === "html" ? ["zip"] : ["zip", "png", "webp", "jpg", "jpeg"];
  await checkpoint();
  const html = type === "html";
  if (html && (await buildingHtml()))
    throw Error("蓝湖已有下载包正在构建，未重复提交。完成后可导入 HTML ZIP。");
  const renew = () =>
    chrome.storage.session.set({
      pending: { id, tab: tab.id, type, types, expires: Date.now() + 150000 },
    });
  await renew();
  const renewTimer = html
    ? setInterval(() => renew().catch(() => {}), 60000)
    : null;
  const bar = $("progress"),
    previous = bar.value;
  const started = Date.now();
  let lastSignal = started;
  function waiting(show = false) {
    $("#restart").hidden = !show;
    $("#manual").hidden = !show;
    $("#manual").style.display = show ? "block" : "none";
  }
  waiting();
  let direct;
  try {
    direct = await openExport(type, id).catch(() => null);
    if (html) bar.removeAttribute("value");
    const startedAfter = new Date().toISOString();
    let tracked;
    const res = await trigger();
    if (res?.review || res === "empty") return res;
    if (html)
      say(
        res.manual
          ? "请在蓝湖点击蓝色「导出代码」，插件正在监听本次 ZIP。"
          : "已点击导出，正在等待蓝湖返回 ZIP。",
      );

    $("#source").value = "";
    for (let n = 0; html || n < 300; n++) {
      if (stopped) throw Error("已停止");
      if (paused) {
        await pause(200);
        n--;
        continue;
      }
      let ready = await direct?.read();
      if (!ready && html) {
        const handoff = "htmlZip:" + id;
        const handedOff = (await chrome.storage.session.get(handoff))[handoff];
        if (handedOff) ready = await fetchDdsZip(handedOff.url);
      }
      if (ready) {
        waiting();
        if (html) say("已收到 HTML 压缩包，正在校验并写入 Version。");
        return await unpack(ready, parts, type);
      }
      if (!html && n === 16) {
        $("#manual").hidden = false;
        $("#manual").style.display = "block";
        say($("#status").textContent + "\n等待蓝湖下载，可补录本次原包。");
      }
      const manual = $("#source").files[0];
      if (manual) return await unpack(manual, parts, type);

      if (stopped) throw Error("已停止");
      if (paused) {
        await pause(200);
        n--;
        continue;
      }
      let [item] = await chrome.downloads.search(
        tracked != null ? { id: tracked } : { filenameRegex: id },
      );
      if (html && !item && tracked == null) {
        const records = await chrome.downloads.search({
          startedAfter,
          limit: 40,
          orderBy: ["-startTime"],
        });
        const candidates = records.filter(isHtmlDownload);
        if (candidates.length > 1)
          throw Error("存在多份新 ZIP，请用「导入 HTML ZIP」指定正确文件。");
        item = candidates[0];
      }
      if (html) {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        if (item) {
          tracked = item.id;
          lastSignal = Date.now();
          waiting();
          const kb = Math.round((item.bytesReceived || 0) / 1024);
          say(
            item.state === "complete"
              ? "下载完成，正在检查原包。"
              : "Chrome 正在下载 HTML · " +
                  kb +
                  " KB。若出现另存为窗口，请确认保存。",
          );
        } else if (await buildingHtml()) {
          lastSignal = Date.now();
          waiting();
          say(
            "蓝湖正在构建 HTML 下载包 · " + elapsed + " 秒。请保持页面打开。",
          );
        } else {
          const idle = Date.now() - lastSignal;
          waiting(idle >= 60000);
          say(
            idle >= 60000
              ? "暂未检测到构建进度或新 ZIP，仍在监听。可补录原包，或确认蓝湖已停止后再重试。"
              : res.manual && lastSignal === started
                ? "请在蓝湖点击「导出代码」，正在监听。"
                : "正在等待蓝湖返回 HTML 压缩包 · " + elapsed + " 秒。",
          );
          if (idle >= 300000)
            throw Error("连续 5 分钟未检测到构建或下载，可导入已有 ZIP。");
        }
      }
      if (item?.state === "interrupted")
        throw Error("Chrome 下载中断：" + (item.error || "请查看下载记录"));
      if (item?.state === "complete") {
        if (stopped) throw Error("已停止");
        if (html) $("#restart").hidden = true;
        const name = item.filename.split("/").pop();
        const file = await readInboxFile(name, item.filename.split("/").at(-2));
        if (!file)
          return {
            pendingFile: name,
            parts,
            type,
            downloadId: item.id,
            location: item.filename.split("/").at(-2),
          };
        return await unpack(file, parts, type);
      }
      await pause(500);
    }
    throw Error(
      type === "html"
        ? tracked != null
          ? "Chrome 下载尚未结束，完成后点「导入 HTML ZIP」。"
          : "没有检测到 Chrome 的 ZIP 下载。请勾选手动提交后重新导出 HTML，或导入已保存的 ZIP。"
        : "未收到对应下载。检查下载记录、保存对话框及蓝湖权限",
    );
  } finally {
    $("#restart").hidden = true;
    clearInterval(renewTimer);
    if (html) bar.value = previous;
    await direct?.close();
    $("#manual").style.display = "none";
    await chrome.storage.session.remove(
      html ? ["pending", "htmlZip:" + id] : "pending",
    );
  }
}

function isHtmlDownload(d) {
  return (
    !d.byExtensionId &&
    !d.incognito &&
    (/\.zip$/i.test(d.filename || "") || /zip/i.test(d.mime || "")) &&
    [d.url, d.finalUrl, d.referrer].some((v) =>
      /^(blob:)?https:\/\/([a-z0-9-]+\.)*lanhuapp\.com\//i.test(v || ""),
    )
  );
}

function confirmModuleArchive(parts, oldCount) {
  const dialog = $("#replaceDialog");
  const media = parts[0] === "切图";
  $("#replaceTitle").textContent = media
    ? "确认替换模块切图"
    : "确认替换模块 HTML";
  $("#replaceScopeDetails").textContent = media
    ? "全量覆盖会用本批勾选的整图和切图替换旧版。未勾选的画板或类型不会出现在新版中。"
    : "全量覆盖会清除旧的时间戳目录。";
  $("#replacePath").textContent = [$("#version").value, ...parts].join(" / ");
  $("#replaceScope").textContent =
    "检测到 " + oldCount + " 份已有导出。归档后，模块下的「当前」会存放新版。";
  return new Promise((resolve) => {
    const end = Date.now() + 10000;
    let timer;
    function finish(mode) {
      clearInterval(timer);
      dialog.close();
      resolve(mode);
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      finish("cancel");
    };
    $("#overwrite").onclick = () => finish("overwrite");
    $("#backup").onclick = () => finish("backup");
    $("#cancelReplace").onclick = () => finish("cancel");
    function tick() {
      const remaining = Math.ceil((end - Date.now()) / 1000);
      if (remaining <= 0) return finish("overwrite");
      $("#seconds").textContent = remaining;
    }
    dialog.showModal();
    tick();
    timer = setInterval(tick, 150);
  });
}
async function writeChecked(dir, name, data) {
  const h = await dir.getFileHandle(name, { create: true });
  const out = await h.createWritable();
  await out.write(data);
  await out.close();
  const stored = await h.getFile();
  if (stored.size !== (data.size ?? data.byteLength))
    throw Error("写入不完整：" + name);
}
async function copyArchive(src, dest, onFile) {
  for await (const [name, handle] of src.entries()) {
    if (handle.kind === "directory") {
      const folder = await dest.getDirectoryHandle(name, { create: true });
      await copyArchive(handle, folder, onFile);
    } else {
      await writeChecked(dest, name, await handle.getFile());
      onFile?.();
    }
  }
}

async function replaceHtml(parts, files) {
  if (
    parts.length !== 3 ||
    parts[0] !== "HTML设计稿" ||
    parts[1] !== task ||
    !/^\d{17}$/.test(parts[2])
  )
    throw Error("HTML 归档路径异常，已停止");
  const moduleParts = parts.slice(0, 2);
  const parent = await directory(versionDir, moduleParts);
  const stageName = "暂存-" + crypto.randomUUID();
  const incoming = await parent.getDirectoryHandle(stageName, { create: true });
  const entries = Object.entries(files);
  try {
    let count = 0;
    archiveProgress("正在暂存并检查新版 HTML", count, entries.length);
    for (const [path, data] of entries) {
      const segments = path.split("/");
      const name = valid(segments.pop());
      const folder = await directory(incoming, segments);
      await writeChecked(folder, name, data);
      archiveProgress("正在暂存并检查新版 HTML", ++count, entries.length);
    }
    await publishModuleArchive(parent, moduleParts, incoming, entries.length);
    return entries.map(([path]) => [...moduleParts, "当前", path].join("/"));
  } finally {
    await parent.removeEntry(stageName, { recursive: true }).catch(() => {});
  }
}

async function archiveFileCount(folder) {
  let count = 0;
  for await (const [, handle] of folder.entries()) {
    count += handle.kind === "directory" ? await archiveFileCount(handle) : 1;
  }
  return count;
}

async function publishMediaArchive(batch, staged) {
  if (!/^\d{17}$/.test(batch)) throw Error("切图批次路径异常，已停止。");
  const moduleParts = ["切图", task];
  const parent = await directory(versionDir, moduleParts);
  let sourceParent, incoming;
  try {
    sourceParent = staged ? await parent.getDirectoryHandle("待归档") : parent;
    incoming = await sourceParent.getDirectoryHandle(batch);
  } catch (error) {
    if (error.name === "NotFoundError") return false;
    throw error;
  }
  archiveProgress("正在检查本批整图和切图");
  try {
    const total = await archiveFileCount(incoming);
    if (!total) return false;
    await publishModuleArchive(
      parent,
      moduleParts,
      incoming,
      total,
      staged ? undefined : batch,
    );
    await sourceParent.removeEntry(batch, { recursive: true }).catch(() => {});
    return true;
  } finally {
    $("#archiveStage").hidden = true;
  }
}

async function publishModuleArchive(
  parent,
  moduleParts,
  incoming,
  total,
  sourceName,
) {
  const currentName = "当前";
  const label = moduleParts[0] === "切图" ? "切图" : "HTML";
  const previous = new Map();
  for await (const [name, handle] of parent.entries()) {
    if (
      handle.kind === "directory" &&
      name !== sourceName &&
      (name === currentName || /^\d{17}$/.test(name))
    )
      previous.set(name, handle);
  }
  const choice = previous.size
    ? await confirmModuleArchive(moduleParts, previous.size)
    : "overwrite";
  if (choice === "cancel")
    throw Error("已取消归档，旧版" + label + "仍在原目录。");

  const token = Date.now() + "-" + crypto.randomUUID().slice(0, 8);
  const scratchName = "恢复-" + token;
  let scratch;
  let retainScratch = false;
  try {
    let savedCurrent;
    if (choice === "backup") {
      archiveProgress("正在保留旧版" + label + "备份");
      const backupRoot = await parent.getDirectoryHandle("备份", {
        create: true,
      });
      const backup = await backupRoot.getDirectoryHandle(token, {
        create: true,
      });
      for (const [name, source] of previous) {
        const dest = await backup.getDirectoryHandle(name, { create: true });
        await copyArchive(source, dest);
        if (name === currentName) savedCurrent = dest;
      }
    } else if (previous.has(currentName)) {
      archiveProgress("正在准备旧版恢复副本");
      scratch = await parent.getDirectoryHandle(scratchName, { create: true });
      savedCurrent = scratch;
      await copyArchive(previous.get(currentName), savedCurrent);
    }

    let touched = false;
    try {
      if (previous.has(currentName)) {
        await parent.removeEntry(currentName, { recursive: true });
        touched = true;
      }
      const dest = await parent.getDirectoryHandle(currentName, {
        create: true,
      });
      touched = true;
      let count = 0;
      archiveProgress("正在写入当前 " + label, count, total);
      await copyArchive(incoming, dest, () =>
        archiveProgress("正在写入当前 " + label, ++count, total),
      );
    } catch (error) {
      if (touched) {
        try {
          await parent
            .removeEntry(currentName, { recursive: true })
            .catch((e) => {
              if (e.name !== "NotFoundError") throw e;
            });
          if (savedCurrent) {
            const restore = await parent.getDirectoryHandle(currentName, {
              create: true,
            });
            await copyArchive(savedCurrent, restore);
          }
        } catch {
          retainScratch = true;
          const recovery = choice === "backup" ? "备份/" + token : scratchName;
          throw Error("写入失败，请从 " + recovery + " 检查恢复副本。");
        }
      }
      throw Error(
        savedCurrent
          ? "写入失败，已恢复旧版 " + label + "。"
          : "写入失败：" + error.message,
      );
    }

    archiveProgress("正在清理旧的时间戳目录");
    for (const name of previous.keys()) {
      if (name !== currentName)
        await parent.removeEntry(name, { recursive: true });
    }
  } finally {
    if (scratch && !retainScratch)
      await parent
        .removeEntry(scratchName, { recursive: true })
        .catch(() => {});
  }
}
