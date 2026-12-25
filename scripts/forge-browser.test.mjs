import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";

const chrome = [process.env.CHROME_BIN, "/usr/bin/google-chrome", chromium.executablePath()].find(path => path && existsSync(path));

test("Forge renders as a page, tablet resize, template switch and Auto continuation", {
  skip: !chrome && !process.env.GITHUB_ACTIONS, timeout: 90000,
}, async () => {
  const result = await build({
    configFile:false, logLevel:"error", publicDir:false,
    resolve:{alias:{"@":resolve("src")}},
    build:{write:false,minify:false,lib:{entry:resolve("forge-fixture-entry.js"),formats:["es"],fileName:"fixture"}},
    plugins:[{
      name:"forge-test",
      enforce:"pre",
      resolveId(id){
        if (id.endsWith("/forge-fixture-entry.js") && !id.includes("?")) return "\0fixture";
        if (["@/lib/social/admin","@/lib/social/forge-disk","@/lib/lang","@/lib/ai/chat-markdown-export","@/lib/ai/stream-client"].includes(id.replace(resolve("src"),"@"))) return "\0mock";
        if (id==="real-forge") return resolve("src/components/yaronetic/forge.tsx");
      },
      load(id){
        if (id==="\0fixture") return `
          import {createRoot} from "react-dom/client";
          import {createElement} from "react";
          import {Forge} from "real-forge";
          createRoot(document.querySelector("#root")).render(createElement(Forge,{owner:"test",onClose:()=>{}}));`;
        if (id==="\0mock") return `
          export const useLang=()=>"en",downloadChatFile=()=>{},listForgeModels=async()=>[{name:"model"}];
          export const forgeDisk=async()=>({op:"saved",id:"test",version:"test"});
          let step=0;
          export async function streamChat(req,callbacks){
            const turn=JSON.parse(req.messages[0].content);
            if (++step===2 && !turn.project[0].content.includes("step 1")) throw Error("stale context");
            callbacks.onDelta(JSON.stringify({summary:"OK",next:step===1?"Continue":"",files:[{path:"index.html",content:"<h1>step "+step+"</h1>"}]}));
          }`;
      }
    }],
    define:{"process.env.NODE_ENV":JSON.stringify("production")},
  });
  const {output} = Array.isArray(result) ? result[0] : result;
  const js = output.find(chunk=>chunk.type==="chunk" && chunk.isEntry).code;
  const css = output.find(chunk=>chunk.fileName.endsWith(".css")).source;
  const browser = await chromium.launch({executablePath:chrome});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.route("http://forge.test/",route=>route.fulfill({contentType:"text/html",body:'<!doctype html><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui}</style><div id="root"></div>'}));
    await page.goto("http://forge.test/");
    await page.addStyleTag({content:css});
    await page.addScriptTag({type:"module",content:js});
    const button = name => page.getByRole("button",{name,exact:true});
    page.setDefaultTimeout(6000);
    const heading = (name, on = page) => on.frameLocator("iframe").getByRole("heading",{name}).waitFor();
    // The conversation comes first; a project is changed by asking.
    await page.getByRole("heading",{name:"What shall we build?"}).waitFor();
    await button("Preview").click();
    await heading("Hello, Forge.");
    for (const [width,height] of [[390,844],[320,568],[740,360],[1280,800]]) {
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>document.querySelector("iframe")?.getBoundingClientRect().height>100);
      assert.ok(await page.locator(".fg").evaluate(el=>el.scrollWidth<=el.clientWidth),`${width}`);
    }
    await button("Tablet").click();
    await button("Expand").click();
    assert.equal(await page.locator("iframe").evaluate(el=>el.clientWidth),768);
    await button("Collapse").click();
    await page.getByLabel("How to apply changes").selectOption("auto");
    await page.getByRole("textbox",{name:"What should change?"}).fill("Update");
    await button("Send").click();
    await heading("step 2");
    await button("Undo").click();
    await heading("Hello, Forge.");
    // Editing by hand: the page runs its own script, and an error is offered to the model.
    await button("Code").click();
    const editor = page.getByRole("textbox",{name:"index.html",exact:true});
    await page.keyboard.press("Control+f");
    await page.getByRole("textbox",{name:"Find",exact:true}).fill("Forge");
    await page.keyboard.press("Escape");
    await editor.fill('<!doctype html><html><head><style>.brand{color:rgb(42, 71, 92)}</style></head><body><a class="brand" href="https://example.com">Aurora</a><h1 id="t">Page</h1><button onclick="missing()">Break</button><script>document.getElementById("t").textContent="Script works";try{parent.document.title}catch{document.body.append("sealed")}</script></body></html>');
    await button("Preview").click();
    await heading("Script works");
    const inner = page.frameLocator("iframe");
    await inner.getByText("sealed").waitFor();
    const brand = inner.getByText("Aurora",{exact:true});
    assert.equal(await brand.evaluate(el=>getComputedStyle(el).color),"rgb(42, 71, 92)");
    await brand.click();
    await heading("Script works");
    await inner.getByRole("button",{name:"Break"}).click();
    await page.getByText(/missing is not defined/).waitFor();
    await button("Fix").waitFor();
    // Reviewed changes wait for a decision.
    await page.getByLabel("How to apply changes").selectOption("review");
    await page.getByRole("textbox",{name:"What should change?"}).fill("Again");
    await button("Send").click();
    await page.getByText("The changes are ready").waitFor();
    await page.locator(".fg-card").getByRole("button",{name:"Apply"}).click();
    await heading(/^step \d$/);
    await button("Projects").click();
    await page.locator(".fg-shelf").getByText("TypeScript",{exact:true}).click();
    await page.getByRole("textbox",{name:"src/main.ts",exact:true}).waitFor();
    // The only error is the one the page inside was asked to make.
    assert.deepEqual(errors.filter(text=>text!=="missing is not defined"),[]);
    const touch = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    await touch.route("http://forge.test/forge", route => route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui}</style><div id="root"></div>'}));
    await touch.goto("http://forge.test/forge");
    await touch.addStyleTag({content:css});
    await touch.addScriptTag({type:"module",content:js});
    const mobile = touch.getByRole("main",{name:"Forge"});
    const projects = mobile.getByRole("button",{name:"Projects",exact:true});
    await projects.waitFor();
    assert.ok((await projects.boundingBox())?.height >= 44);
    await projects.tap();
    await mobile.getByRole("button",{name:"Landing",exact:true}).tap();
    await mobile.locator(".fg-shelf").waitFor({state:"hidden"});
    const preview = mobile.getByRole("button",{name:"Preview",exact:true});
    assert.ok((await preview.boundingBox())?.height >= 44);
    await mobile.locator("iframe").contentFrame().getByRole("heading",{name:"Aurora."}).waitFor();
    assert.ok(await mobile.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await touch.close();
  } finally {await browser.close();}
});
