importScripts("direct.js");

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (
    item.byExtensionId ||
    ![item.url, item.referrer, item.finalUrl].some((s) =>
      /^(blob:)?https:\/\/([a-z0-9-]+\.)*lanhuapp\.com\//i.test(s || ""),
    )
  )
    return;
  chrome.storage.session
    .get("pending")
    .then(async ({ pending: q }) => {
      if (
        !q ||
        Date.now() > q.expires ||
        !q.types.includes(item.filename.split(".").pop().toLowerCase())
      )
        return suggest();
      const [a] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      if (a?.id !== q.tab) return suggest();
      if (
        q.type === "html" &&
        item.state === "in_progress" &&
        (item.danger === "safe" || item.danger === "accepted") &&
        item.referrer?.startsWith("https://dds.lanhuapp.com/") &&
        isDdsZipUrl(item.finalUrl || item.url)
      ) {
        // Filename determination precedes Chrome's save dialog for this download.
        const handoff = "htmlZip:" + q.id;
        const current = await chrome.storage.session.get(["pending", handoff]);
        if (current.pending?.id !== q.id || current[handoff]) return suggest();
        await chrome.storage.session.set({
          [handoff]: { url: item.finalUrl || item.url, downloadId: item.id },
        });
        await chrome.downloads.cancel(item.id);
        return suggest();
      }
      await chrome.storage.session.remove("pending");
      suggest({
        filename: "LanhuInbox/" + q.id + "-" + item.filename.split("/").pop(),
        conflictAction: "uniquify",
      });
    })
    .catch(() => suggest());
  return true;
});
