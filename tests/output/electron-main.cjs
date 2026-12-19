"use strict";

// Loads the real console page in a hidden window and runs the tests in
// page/ in it. Nothing can leave this process: it doesn't have the app's
// file and USB access and every network request is refused, so it's safe to
// run while Light Spark is open and driving a show. Settings go in a throwaway folder.
const { app, BrowserWindow, session } = require("electron");
const fs = require("fs");
const path = require("path");

const [, , work, only = ""] = process.argv;
const finish = result => {
  fs.writeFileSync(path.join(work, "result.json"), JSON.stringify(result));
  app.exit(0);
};
process.on("uncaughtException", error => finish({ fatal: error.stack }));
process.on("unhandledRejection", error => finish({ fatal: error?.stack || String(error) }));

app.setPath("userData", path.join(work, "profile"));
app.dock?.hide();
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: !/^(file|data|blob|devtools):/.test(details.url) });
  });
  const win = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: { backgroundThrottling: false, contextIsolation: false, nodeIntegration: false, preload: path.join(__dirname, "preload.cjs") } });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, allow) => allow(false));
  const page = path.join(__dirname, "..", "..", "index.html");
  // The outputs are read as the page starts, so they're saved first.
  await win.loadFile(page);
  await win.webContents.executeJavaScript(`localStorage.setItem("lighting-multi-outputs", JSON.stringify([
    { id: "test", protocol: "artnet", universe: 0, source: 1, target: "127.0.0.1", enabled: true }
  ])); 1`);
  await win.loadFile(page);
  // TEST_SLOW=4 npm run test:output: as on a computer four times slower, to
  // find tests (and parts of the console) that only work on a fast one.
  if (Number(process.env.TEST_SLOW) > 1) {
    win.webContents.debugger.attach();
    await win.webContents.debugger.sendCommand("Emulation.setCPUThrottlingRate", { rate: Number(process.env.TEST_SLOW) });
  }
  const folder = path.join(__dirname, "page");
  const files = ["helpers.js", ...fs.readdirSync(folder).filter(f => f.endsWith(".js") && f !== "helpers.js").sort()];
  for (const file of files) await win.webContents.executeJavaScript(`${fs.readFileSync(path.join(folder, file), "utf8")}\n0 //# sourceURL=${file}`);
  finish({ tests: await win.webContents.executeJavaScript(`T.run(${JSON.stringify(only)})`) });
});
