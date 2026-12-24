// Blue Lake's observed HTML export bucket. Limit direct reads to its ZIP URLs.
function isDdsZipUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://dds-online.oss-cn-beijing.aliyuncs.com" &&
      !url.username &&
      !url.password &&
      /\.zip$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

// One export at a time. No page code receives a directory handle.
async function exportBridge(command, key, type, offset) {
  const host = location.hostname;
  if (host !== "lanhuapp.com" && host !== "dds.lanhuapp.com") return null;
  const state = window[key];
  if (state && command === "read") state.refresh?.();
  if (command === "close") {
    state?.close();
    return null;
  }
  if (command === "read") {
    if (state?.source) return { source: state.source };
    if (!state?.file) return null;
    const file = state.file;
    const chunk = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file.slice(offset, offset + 1048576));
    });
    return { name: state.name, size: file.size, chunk };
  }
  if (command !== "open" || state) return null;
  const create = URL.createObjectURL;
  const nativeOpen = window.open;
  function recordZip(value) {
    if (taken || type !== "html" || host !== "dds.lanhuapp.com") return false;
    try {
      const url = new URL(value, location.href);
      if (
        url.origin !== "https://dds-online.oss-cn-beijing.aliyuncs.com" ||
        url.username ||
        url.password ||
        !/\.zip$/i.test(url.pathname)
      )
        return false;
      taken = true;
      entry.source = url.href;
      restore();
      return true;
    } catch {
      return false;
    }
  }
  function openExportLink(url, ...options) {
    if (url && recordZip(url)) return null;
    return nativeOpen.call(this, url, ...options);
  }
  const blobs = new Map();
  function remember(blob) {
    const url = create.call(URL, blob);
    if (
      blob instanceof Blob &&
      blob.size > 0 &&
      !blob.type.startsWith("image/")
    ) {
      blobs.set(url, blob);
      if (blobs.size > 4) blobs.delete(blobs.keys().next().value);
      blob
        .slice(0, 4)
        .arrayBuffer()
        .then((b) => {
          const h = new Uint8Array(b);
          if (
            window[key] === entry &&
            !entry.file &&
            h[0] === 80 &&
            h[1] === 75 &&
            h[2] === 3 &&
            h[3] === 4
          ) {
            entry.name = "LanhuProject.zip";
            entry.file = blob;
          }
        })
        .catch(() => {});
    }
    return url;
  }
  const proto = HTMLAnchorElement.prototype;
  const click = proto.click,
    dispatch = proto.dispatchEvent,
    had = Object.hasOwn(proto, "dispatchEvent");
  let taken = false;
  let timer;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(close, 160000);
  };
  const entry = (window[key] = { close, refresh });
  refresh();
  if (type === "html" && host === "dds.lanhuapp.com" && create)
    URL.createObjectURL = remember;
  if (type === "html" && host === "dds.lanhuapp.com")
    window.open = openExportLink;
  function restore() {
    if (window.open === openExportLink) window.open = nativeOpen;
    if (URL.createObjectURL === remember) URL.createObjectURL = create;
    blobs.clear();
    if (proto.click === handleClick) proto.click = click;
    if (proto.dispatchEvent === handleDispatch) {
      if (had) proto.dispatchEvent = dispatch;
      else delete proto.dispatchEvent;
    }
    document.removeEventListener("click", onClick, true);
  }
  function close() {
    restore();
    clearTimeout(timer);
    delete window[key];
  }
  function capture(a) {
    if (taken || !a) return false;
    if (recordZip(a.href)) return true;
    if (
      type === "html" &&
      host !== "dds.lanhuapp.com" &&
      !/\.zip$/i.test(a.download)
    )
      return false;
    const codeBlob =
      type === "html" && a.href.startsWith("blob:" + location.origin + "/");
    if (!codeBlob && !a.hasAttribute("download")) return false;
    const url = a.href,
      name = a.download.split(/[\\/]/).pop();
    if (
      !codeBlob &&
      !(
        /\.(zip|png|jpe?g|webp)$/i.test(name) ||
        (!name && url.startsWith("blob:"))
      )
    )
      return false;
    if (!codeBlob && type === "html" && name && !/\.zip$/i.test(name))
      return false;
    if (!(
      url.startsWith("blob:" + location.origin + "/") ||
      /^data:(image\/|application\/zip)/i.test(url) ||
      /^https:\/\/([\w-]+\.)*lanhuapp\.com\//i.test(url)
    ))
      return false;
    taken = true;
    entry.name = name;
    // Start reading immediately, before the site's URL.revokeObjectURL.
    (blobs.has(url)
      ? Promise.resolve(new Response(blobs.get(url)))
      : fetch(url)
    )
      .then(async (r) => {
        if (!r.ok) throw Error();
        const file = await r.blob();
        const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        const ext =
          bytes[0] === 80 && bytes[1] === 75
            ? "zip"
            : bytes[0] === 137 && bytes[1] === 80
              ? "png"
              : bytes[0] === 255 && bytes[1] === 216
                ? "jpg"
                : bytes[0] === 82 && bytes[1] === 73
                  ? "webp"
                  : "";
        if (!ext || (type === "html" && ext !== "zip")) throw Error();
        entry.name = name || "蓝湖." + ext;
        entry.file = file;
      })
      .catch(() => {
        if (window[key] === entry) click.call(a);
      });
    restore();
    return true;
  }
  function handleClick() {
    if (!capture(this)) return click.call(this);
  }
  function handleDispatch(e) {
    if (e.type === "click" && capture(this)) return false;
    return dispatch.call(this, e);
  }
  function onClick(e) {
    if (!e.isTrusted && capture(e.target.closest?.("a[href]")))
      e.preventDefault();
  }
  proto.click = handleClick;
  proto.dispatchEvent = handleDispatch;
  document.addEventListener("click", onClick, true);
  return true;
}
async function openExport(type, id) {
  const key = "__lhExport_" + id;
  const run = async (command, offset = 0, frame) =>
    chrome.scripting.executeScript({
      target: {
        tabId: tab.id,
        ...(frame == null ? { allFrames: true } : { frameIds: [frame] }),
      },
      world: "MAIN",
      func: exportBridge,
      args: [command, key, type, offset],
    });
  const opened = await run("open");
  if (type === "html" && !opened.some((x) => x.frameId !== 0 && x.result)) {
    await run("close");
    throw Error("蓝湖代码面板未就绪，请打开代码页后只重试 HTML");
  }
  return {
    close: () => run("close").catch(() => {}),
    async read() {
      const first = (await run("read")).find((r) => r.result);
      if (!first) return null;
      if (first.result.source) return fetchDdsZip(first.result.source);
      let { size, name } = first.result;
      if (size > 800000000) throw Error("原包过大，请分批下载");
      const chunks = [];
      for (let pos = 0; pos < size; pos += 1048576) {
        if (stopped) throw Error("已停止");
        const part = pos
          ? (await run("read", pos, first.frameId))[0].result
          : first.result;
        if (!part?.chunk) throw Error("文件读取中断，请重试");
        const s = atob(part.chunk),
          bytes = new Uint8Array(s.length);
        for (let j = 0; j < s.length; j++) bytes[j] = s.charCodeAt(j);
        chunks.push(bytes);
      }
      const file = new File(chunks, [name]);
      if (file.size !== size) throw Error("文件大小不符");
      return file;
    },
  };
}

async function fetchDdsZip(url) {
  if (!isDdsZipUrl(url)) throw Error("HTML 下载地址与蓝湖导出来源不符。");
  say("正在接收蓝湖 HTML ZIP…");
  const controller = new AbortController();
  let deadline;
  const refreshDeadline = () => {
    clearTimeout(deadline);
    deadline = setTimeout(() => controller.abort(), 60000);
  };
  refreshDeadline();
  const stopWatch = setInterval(() => {
    if (stopped) controller.abort();
  }, 250);
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok || !response.body)
      throw Error(
        "蓝湖原包读取失败（HTTP " + response.status + "），请重新导出 HTML。",
      );
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    let lastShown = -1;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      refreshDeadline();
      size += value.byteLength;
      if (size > 800000000) throw Error("原包过大，请分批导出。");
      chunks.push(value);
      const mb = Math.floor(size / 1048576);
      if (mb !== lastShown) {
        lastShown = mb;
        say("正在接收 HTML ZIP · " + mb + " MB");
      }
    }
    const file = new File(chunks, "LanhuProject.zip");
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (
      header[0] !== 80 ||
      header[1] !== 75 ||
      header[2] !== 3 ||
      header[3] !== 4
    )
      throw Error("蓝湖服务器未返回可归档的 ZIP，请重新导出 HTML。");
    return file;
  } catch (error) {
    if (stopped) throw Error("已停止");
    if (error.name === "AbortError")
      throw Error("接收蓝湖 ZIP 超时，请重新导出 HTML。");
    throw error;
  } finally {
    clearInterval(stopWatch);
    clearTimeout(deadline);
    controller.abort();
  }
}
