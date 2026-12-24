// Runs in Chrome's isolated world. Only rendered Lanhu controls are used.
async function interact(op, arg) {
  const all = (s, r = document) => Array.from(r.querySelectorAll(s)),
    visible = (e) =>
      e &&
      e.getClientRects().length &&
      getComputedStyle(e).visibility !== "hidden";
  const find = (s) => all(s).find(visible),
    txt = (e) => e.textContent.trim();
  const text = (s, v) => all(s).find((e) => visible(e) && txt(e) === v);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, msg, tries = 60) {
    for (let n = 0; n < tries; n++) {
      let e = fn();
      if (e) return e;
      await sleep(200);
    }
    throw Error(msg);
  }
  const nodes = () =>
    all("[node-id]").filter(
      (e) =>
        e.querySelector(".l-tree-node__label_desc") &&
        (e.classList.contains("is-leafstate") ||
          (!e.querySelector("[node-id]") &&
            Array.from(e.querySelectorAll("use")).some((icon) =>
              /image$/.test(
                icon.getAttribute("xlink:href") ||
                  icon.getAttribute("href") ||
                  "",
              ),
            ))),
    );
  const cards = () =>
    all(".page-box").filter(
      (e) => visible(e) && e.querySelector(".page-imgbox"),
    );
  const title = (e) => txt(e.querySelector(".page-title"));
  try {
    if (op === "domain") return location.hostname;
    if (op === "list" || op === "refreshList") {
      const groups = all(".project-nav-tree-node:not(.is-leafstate)").filter(
        (e) =>
          visible(e) &&
          e.querySelector(
            ":scope > .l-tree-node__content .l-tree-node__label_statistics",
          ),
      );
      const nameOf = (group) =>
        txt(
          group.querySelector(
            ":scope > .l-tree-node__content .l-tree-node__label_desc",
          ),
        );
      const requested = arg?.groups || [];
      if (op === "refreshList" && !groups.length && !nodes().some(visible))
        throw Error("蓝湖目录还没加载，请等待页面打开后再刷新");
      const g =
        groups.find((e) => requested.includes(nameOf(e))) ||
        groups.find((e) => e.classList.contains("is-current")) ||
        groups.find((e) => e.getAttribute("aria-checked") === "true") ||
        (!nodes().some(visible) &&
          groups.find(
            (e) =>
              parseInt(txt(e.querySelector(".l-tree-node__label_statistics"))) >
              0,
          ));
      const toExpand = requested.length
        ? groups.filter((e) => requested.includes(nameOf(e)))
        : g
          ? [g]
          : [];
      for (const group of toExpand) {
        const header = group.querySelector(":scope > .l-tree-node__content");
        const expected = parseInt(
          txt(header.querySelector(".l-tree-node__label_statistics")),
        );
        if (expected > 0) {
          const arrow = header.querySelector(".l-tree-node__expand-icon");
          if (
            !group.classList.contains("is-expanded") &&
            !all("[node-id]", group).some(visible)
          )
            arrow?.click();
          await until(
            () =>
              nodes().filter((e) => group.contains(e) && visible(e)).length >=
              expected,
            nameOf(group) + " 尚未完整展开，请点击版本号左边的小箭头后重试。",
            35,
          );
        }
      }

      for (let i = 0; i < 8 && !nodes().some(visible) && op === "list"; i++)
        await sleep(200);
      const activeFolder = g;
      const list = nodes()
        .filter(visible)
        .map((e) => {
          const g = e.parentElement.closest("[node-id]");
          return {
            id: e.getAttribute("node-id"),
            activeGroup:
              !!g &&
              !!e.closest(".project-nav-tree-node") &&
              g === activeFolder,
            name: txt(e.querySelector(".l-tree-node__label_desc")),
            group:
              g
                ?.querySelector(".l-tree-node__label_desc")
                ?.textContent.trim() || "未分组",
          };
        });
      if (op === "refreshList")
        return {
          boards: list,
          refreshedGroups: requested.length ? requested : toExpand.map(nameOf),
        };
      return list;
    }
    if (op === "original") {
      const e = nodes().find((n) => n.getAttribute("node-id") === arg.id);
      if (!visible(e))
        return { error: "当前网页没有显示这张画板", code: "ORIGINAL_MENU" };
      e.scrollIntoView({ block: "center" });
      await sleep(250);
      const label = e.querySelector(".l-tree-node__label_desc"),
        r = label.getBoundingClientRect();
      const opts = {
        bubbles: true,
        cancelable: true,
        button: 2,
        buttons: 2,
        clientX: r.left + 4,
        clientY: r.top + 6,
        view: window,
      };
      label.dispatchEvent(new MouseEvent("mousedown", opts));
      label.dispatchEvent(new MouseEvent("contextmenu", opts));
      label.dispatchEvent(new MouseEvent("mouseup", { ...opts, buttons: 0 }));
      const menuAction = () => {
        const labels = all(
          ".operate-list .downloadImg, .operate-list .operate-item p",
        );
        return labels.find(
          (label) =>
            visible(label) &&
            (label.classList.contains("downloadImg") ||
              txt(label) === "下载设计图"),
        );
      };
      let action = await until(
        menuAction,
        "蓝湖未显示「下载设计图」",
        10,
      ).catch(() => null);
      if (!action) {
        const more = all(".l-tree-node__label_operate use", e).find(
          (icon) =>
            (icon.getAttribute("href") || icon.getAttribute("xlink:href")) ===
            "#l-icon-3-0-more",
        );
        const trigger = more?.closest(".l-tree-node__label_icon");
        if (visible(trigger)) {
          trigger.click();
          action = await until(
            menuAction,
            "蓝湖未显示「下载设计图」",
            10,
          ).catch(() => null);
        }
      }
      if (
        !action ||
        action.closest(".disabled-item, [aria-disabled='true'], [disabled]")
      )
        return {
          error: action
            ? "蓝湖当前禁用了「下载设计图」"
            : "蓝湖未显示「下载设计图」",
          code: "ORIGINAL_MENU",
        };
      action.click();
      return true;
    }
    if (op === "slice" || op === "code") {
      const q = new URLSearchParams(location.hash.split("?")[1]);
      if (q.get("image_id") !== arg.id) throw Error("当前详情与画板不符");
      if (op === "code") {
        const code = await until(() => find(".tab-name.code"), "没有代码按钮");
        await sleep(1100);
        code.click();
        return true;
      }
      const button = await until(() => find("#download_pic"), "没有切图工具");
      if (!find(".down_btn")) {
        await sleep(700);
        const currentButton = find("#download_pic");
        if (!find(".down_btn")) (currentButton || button).click();
      }
      const down = await until(() => {
        if (/暂无切图|没有切图|无切图/.test(document.body.innerText || ""))
          return "empty";
        const control = find(".down_btn");
        if (control && /下载\s*[1-9]\d*\s*个切图/.test(txt(control)))
          return control;
        return null;
      }, "未加载可下载的切图，请检查蓝湖切图面板。");
      if (down === "empty") return "empty";
      const check = find(".checked-all-switch");
      if (check && !check.classList.contains("checked-all")) {
        check.click();
        await sleep(300);
      }
      if (!/下载\s*[1-9]\d*\s*个切图/.test(txt(down))) {
        if (/暂无切图|没有切图|无切图/.test(document.body.innerText))
          return "empty";
        throw Error("没有可下载切图或切图未加载");
      }
      if (!find(".checked-all-switch.checked-all")) throw Error("未确认全选");
      const menus = () =>
        all(".mu-dropDown-menu-text-overflow").filter(visible);
      if (!menus().length) text("div,span", "下载配置")?.click();
      await sleep(300);
      for (const [i, v] of ["PNG", "iOS", "不压缩"].entries()) {
        if (menus().some((e) => txt(e) === v)) continue;
        const m = menus()[i];
        if (!m) throw Error("请在切图面板设置 " + v);
        m.click();
        const option = await until(
          () => text(".mu-menu-item-title,.mu-item-title,.mu-menu-item,li", v),
          "请在切图面板设置 " + v,
          10,
        );
        option.click();
        await sleep(350);
      }
      const boxes = () => all("label.check_btn").filter(visible);
      for (const x of [3, 2, 1]) {
        const item = boxes().find((e) => txt(e).includes("@" + x + "x"));
        if (!item) throw Error("请展开下载配置并选择 iOS");
        if (item.querySelector("input").checked !== (x === 3)) {
          item.click();
          await sleep(150);
        }
      }
      if (
        !["PNG", "iOS", "不压缩"].every((v) =>
          menus().some((e) => txt(e) === v),
        ) ||
        boxes()
          .filter((e) => e.querySelector("input").checked)
          .map(txt)
          .join() !== "高清视网膜 @3x"
      )
        throw Error("切图参数不符，已停止");
      if (down.disabled || !find(".checked-all-switch.checked-all"))
        throw Error("下载按钮不可用");
      down.click();
      return true;
    }
    if (["match", "review", "submit"].includes(op)) {
      if (location.hostname !== "dds.lanhuapp.com")
        throw Error("未进入蓝湖代码页");
      const panel = () =>
        find(".page-list") || text("span,div,label", "框架选择");
      if (!cards().length && !panel()) {
        if (op === "submit")
          throw Error("提交前导出窗口已关闭，未重复提交。请先检查下载记录。");
        const open = await until(
          () => panel() || text("span,div,button", "代码下载"),
          "代码页面尚未就绪",
        );
        if (!panel() && !cards().length) open.click();
      }
      let previous = 0,
        stable = 0;
      for (let i = 0; i < 150; i++) {
        const n = cards().length;
        stable = n && n === previous ? stable + 1 : 0;
        previous = n;
        if (stable >= 4) break;
        await sleep(200);
      }
      if (!previous || stable < 4)
        throw Error(
          "画板列表仍在加载（已读 " +
            previous +
            " 张），请保持面板打开后点只重试 HTML。",
        );
      function format() {
        const labels = all("label,span,div,p,h3,h4,strong").filter(
          (e) =>
            visible(e) &&
            e.textContent.length < 35 &&
            /^框架选择[：:]?$/.test(txt(e)),
        );
        let scope = labels.at(-1);
        while (scope && scope !== document.body) {
          const fields = all("input.el-input__inner", scope).filter(
            (e) =>
              visible(e) &&
              ["Vue.js", "React", "HTML", "微信小程序", "uni-app"].includes(
                e.value,
              ),
          );
          if (fields.length === 1) return fields[0];
          if (fields.length > 1) break;
          scope = scope.parentElement;
        }
        throw Error("没有定位到基础配置的框架选择，请在蓝湖打开代码下载面板。");
      }
      async function setHtml() {
        const input = format();
        if (input.value !== "HTML") {
          input.click();
          const item = await until(
            () => {
              const options = all(".el-select-dropdown__item").filter(
                (e) => visible(e) && txt(e) === "HTML",
              );
              return options.length === 1 ? options[0] : null;
            },
            "请手动选择基础配置里的 HTML，然后点核对继续",
            15,
          );
          item.click();
          await sleep(650);
        }
        if (format().value !== "HTML")
          throw Error("导出框架未切换到 HTML，已停止");
      }
      await setHtml();
      const checked = (e) => !!e.querySelector(".page-imgbox.ischeck");
      const norm = (s) =>
        s
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[\s\p{P}\p{S}]+/gu, "");
      const list = cards(),
        expected = arg
          .map((a) => {
            if (list.some((c) => title(c) === a.name)) return a.name;
            const similar = list.filter((c) => norm(title(c)) === norm(a.name));
            return similar.length === 1 ? title(similar[0]) : a.name;
          })
          .sort();
      if (op === "match") {
        for (const e of list) {
          const name = title(e),
            n = expected.filter((v) => v === name).length;
          const wanted =
            n > 0 && list.filter((c) => title(c) === name).length === n;
          if (wanted && !checked(e)) {
            e.querySelector(".page-imgbox").click();
            await sleep(45);
          }
        }
        await sleep(400);
      }
      await setHtml();
      const actual = cards().filter(checked).map(title).sort();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        const missing = expected.slice(),
          extra = [];
        for (const a of actual)
          if (missing.includes(a)) missing.splice(missing.indexOf(a), 1);
          else extra.push(a);
        if (op === "review" && !missing.length)
          return { ready: true, names: actual };
        return {
          review: true,
          msg:
            "已勾选 " +
            actual.length +
            " / " +
            expected.length +
            (missing.length ? "。缺少：" + missing.join("、") : "") +
            (extra.length ? "。保留额外勾选：" + extra.join("、") : "") +
            "。核对后点确认导出。",
        };
      }
      if (op !== "submit") return { ready: true };
      const label = text("button,span", "导出代码") || text("div", "导出代码");
      const btn = label?.closest("button") || label;
      if (!btn || btn.closest("button")?.disabled)
        throw Error("导出按钮不可用");
      btn.click();
      await sleep(600);
      const msg = all(
        ".el-message--error,.el-notification__content,.el-message--warning",
      ).find(visible);
      if (msg) throw Error("蓝湖提示：" + txt(msg).slice(0, 160));
      return true;
    }
    throw Error("未知操作");
  } catch (e) {
    return { error: e.message };
  }
}
