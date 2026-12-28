// Responsive / console-error sweep for UniSync.
//
// Drives the locally installed Chrome (or Edge) against a running dev/prod
// server. Checks every page for each role at several viewport widths and
// reports horizontal overflow, non-200 responses and console errors.
//
// Usage:
//   npm run audit:ui                      # 360, 390, 768, 1440 across all demo roles
//   $env:VIEWPORTS="360x740,390x844"; $env:ROLES="admin,student"; npm run audit:ui
//   $env:FORCE_SHOTS="1"; $env:OUT_DIR="C:\temp\shots"; npm run audit:ui
//
// Note: requires `npm run dev` (or `npm run start`) to be running.
// Screenshots are only written for viewports <= 390 px.
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OUT = process.env.OUT_DIR || path.join(os.tmpdir(), "unisync-ui-audit");
fs.mkdirSync(OUT, { recursive: true });

const rolePages = {
  admin: [
    "/admin/dashboard", "/admin/users", "/admin/offerings", "/admin/terms", "/admin/courses",
    "/admin/programmes", "/admin/coordinators", "/admin/settings", "/admin/import",
    "/admin/audit", "/admin/overrides", "/admin/reports", "/admin/workload", "/calendar",
    "/notifications", "/profile", "/offerings", "/workload", "/reports",
  ],
  kasun: ["/dashboard", "/offerings", "/calendar", "/workload", "/reports", "/notifications", "/profile"],
  nimal: ["/dashboard", "/overrides", "/reports", "/calendar", "/notifications", "/profile"],
  student: ["/dashboard", "/calendar", "/workload", "/reports", "/notifications", "/profile"],
};

const roleEmails = {
  admin: "admin@unisync.test",
  kasun: "kasun@unisync.test",
  nimal: "nimal@unisync.test",
  student: "student1@unisync.test",
};

const viewports = (process.env.VIEWPORTS || "360x740,390x844,768x1024,1440x900")
  .split(",")
  .map((v) => {
    const [width, height] = v.split("x").map(Number);
    return { width, height };
  });
const roles = (process.env.ROLES || "admin,kasus,nimal,student").split(",");
const shots = process.env.SHOTS !== "0";
const onlyIssueShots = process.env.ALL_SHOTS !== "1";

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
const report = [];

const colorScheme = process.env.COLOR_SCHEME === "dark" ? "dark" : "light";

async function loginContext(email) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme });
  const res = await context.request.post(`${BASE}/api/v1/auth/login`, {
    data: { email, password: "Password@123" },
    headers: { Origin: BASE },
  });
  if (!res.ok()) throw new Error(`login failed ${email}: ${res.status()}`);
  return context;
}

const overflowProbe = `(() => {
  const vw = document.documentElement.clientWidth;
  const docOverflow = document.documentElement.scrollWidth - vw;
  const bodyOverflow = document.body.scrollWidth - vw;
  const isScrollable = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll|hidden)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  const bad = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none" || s.position === "fixed") continue;
    if ((r.right > vw + 1.5) && !isScrollable(el)) {
      const cls = (typeof el.className === "string" ? el.className : "").slice(0, 90);
      bad.push({ tag: el.tagName.toLowerCase(), cls, right: Math.round(r.right), left: Math.round(r.left), w: Math.round(r.width), text: (el.innerText || "").trim().slice(0, 40).replace(/\\s+/g, " ") });
      if (bad.length >= 6) break;
    }
  }
  return { vw, docOverflow, bodyOverflow, bad };
})()`;

for (const role of roles) {
  const context = await loginContext(roleEmails[role]);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => consoleErrors.push("PAGEERROR " + String(e).slice(0, 160)));

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    for (const p of rolePages[role]) {
      consoleErrors.length = 0;
      let status = 200;
      try {
        const resp = await page.goto(BASE + p, { waitUntil: "domcontentloaded", timeout: 30000 });
        status = resp ? resp.status() : 0;
        await page.waitForSelector("main", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(p === "/calendar" ? 1800 : 500);
        await page
          .waitForFunction(() => document.querySelectorAll(".animate-pulse-soft").length === 0, null, { timeout: 6000 })
          .catch(() => {});
        await page.waitForTimeout(p === "/calendar" ? 1200 : 600);
      } catch (e) {
        report.push({ role, vp: `${vp.width}x${vp.height}`, path: p, error: String(e).slice(0, 120) });
        continue;
      }
      const probe = await page.evaluate(overflowProbe).catch(() => null);
      if (!probe) { report.push({ role, vp: `${vp.width}x${vp.height}`, path: p, error: "probe failed" }); continue; }
      const h1 = await page.evaluate(`(document.querySelector("main h1")||document.querySelector("h1")||{}).innerText || ""`).catch(() => "");
      const issue = probe.docOverflow > 1 || probe.bad.length > 0 || probe.bodyOverflow > 1;
      const errs = [...new Set(consoleErrors)].filter((e) => !/Failed to load resource/.test(e));
      report.push({ role, vp: `${vp.width}x${vp.height}`, path: p, status, h1: h1.slice(0, 40), docOverflow: probe.docOverflow, bodyOverflow: probe.bodyOverflow, bad: probe.bad.slice(0, 3), errs: errs.slice(0, 2), issue });
      if (shots && vp.width <= 390 && (!onlyIssueShots || issue || process.env.FORCE_SHOTS === "1")) {
        const name = `${role}${p.replace(/\//g, "_")}_${vp.width}${process.env.SHOT_SUFFIX || ""}.jpg`;
        await page.screenshot({ path: path.join(OUT, name), type: "jpeg", quality: 62, fullPage: false }).catch(() => {});
      }
    }
  }
  await context.close();
}
await browser.close();

const problems = report.filter((r) => r.error || r.issue || (r.errs && r.errs.length) || r.status !== 200);
console.log(`TOTAL checked=${report.length} problems=${problems.length}`);
for (const r of problems) {
  console.log(`\n[${r.role} ${r.vp}] ${r.path} status=${r.status} docOverflow=${r.docOverflow} h1=${r.h1 || ""} ${r.error || ""}`);
  if (r.errs && r.errs.length) console.log("  errs:", r.errs.join(" | "));
  for (const b of r.bad || []) console.log(`  overflow: <${b.tag}> right=${b.right} left=${b.left} w=${b.w} cls="${b.cls}" text="${b.text}"`);
}
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
