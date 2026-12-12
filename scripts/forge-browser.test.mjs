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
    await page.getByRole("textbox",{name:"index.html",exact:true}).click();
    await button("Find in file").click();
    await page.getByRole("textbox",{name:"Find in file",exact:true}).fill("Forge");
    await button("Find in file").click();
    await button("Preview").click();
    const heading = name => page.frameLocator("iframe").getByRole("heading",{name}).waitFor();
    await heading("Hello, Forge.");
    for (const [width,height] of [[390,844],[320,568],[740,360],[1280,800]]) {
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>document.querySelector("iframe")?.getBoundingClientRect().height>100);
      assert.ok(await page.locator(".forge-studio").evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
    await button("768").click();
    await button("Expand").click();
    assert.equal(await page.locator("iframe").evaluate(el=>el.clientWidth),768);
    await button("Collapse").click();
    await button("Code").click();
    await page.getByRole("button",{name:/Auto ·/}).click();
    await page.getByPlaceholder("What should change?").fill("Update");
    await button("Propose changes").click();
    await heading("step 2");
    await button("Undo changes").click();
    await heading("Hello, Forge.");
    await page.getByRole("textbox",{name:"index.html",exact:true}).fill('<!doctype html><html><head><style>.brand{color:rgb(42, 71, 92)}</style></head><body><header><a class="brand" href="#">Aurora</a></header><main><h1>Mobile page</h1></main></body></html>');
    await heading("Mobile page");
    const brand = page.frameLocator("iframe").getByText("Aurora",{exact:true});
    assert.equal(await brand.evaluate(el=>getComputedStyle(el).color),"rgb(42, 71, 92)");
    assert.equal(await brand.getAttribute("href"),null);
    await button("Projects").click();
    await page.locator(".forge-shelf").getByText("TypeScript",{exact:true}).click();
    await page.getByRole("textbox",{name:"src/main.ts",exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    const touch = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    await touch.route("http://forge.test/forge", route => route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui}</style><div id="root"></div>'}));
    await touch.goto("http://forge.test/forge");
    await touch.addStyleTag({content:css});
    await touch.addScriptTag({type:"module",content:js});
    const mobile = touch.getByRole("main",{name:"VVVion Forge"});
    const projects = mobile.getByRole("button",{name:"Projects",exact:true});
    await projects.waitFor();
    assert.ok((await projects.boundingBox())?.height >= 44);
    await projects.tap();
    await mobile.getByRole("button",{name:"Landing",exact:true}).tap();
    await mobile.getByLabel("Projects ×").waitFor({state:"hidden"});
    const preview = mobile.getByRole("button",{name:"Preview",exact:true});
    assert.ok((await preview.boundingBox())?.height >= 44);
    await preview.tap();
    await mobile.locator("iframe").contentFrame().getByRole("heading",{name:"Aurora."}).waitFor();
    assert.ok(await mobile.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await touch.close();
  } finally {await browser.close();}
});
