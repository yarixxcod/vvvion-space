import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/components/yaronetic/mic-button.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));

function fakeComponent({ready = true, deferMic = false, deferResponse = false} = {}) {
  let cursor = 0;
  const hooks = [], cleanups = [], effects = [];
  let draft = "Черновик\n", busy = false, streams = 0, native = 0, posts = [], requests = [], errors = [];
  let releaseMic, respond;
  const React = {
    useRef(initial) {
      const id = cursor++;
      return hooks[id] ||= {current: initial};
    },
    useState(initial) {
      const id = cursor++;
      if (!(id in hooks)) hooks[id] = initial;
      return [hooks[id], next => hooks[id] = typeof next === "function" ? next(hooks[id]) : next];
    },
    useEffect(fn, dependencies) {
      const id = cursor++;
      const before = hooks[id];
      if (!before || dependencies.some((value, i) => value !== before[i])) {
        hooks[id] = dependencies;
        effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); });
      }
    },
  };
  const jsx = (type, props) => ({type,props});
  const toast = {error: message => errors.push(message)};
  class Recorder {
    static isTypeSupported(type) { return type === "audio/ogg;codecs=opus"; }
    constructor(stream, options) {this.mimeType = options.mimeType; this.state = "inactive";}
    start() {this.state = "recording";}
    stop() {
      this.state = "inactive";
      queueMicrotask(() => {
        this.ondataavailable?.({data: new Blob([new Uint8Array(1024)], {type: this.mimeType})});
        this.onstop?.();
      });
    }
  }
  const getStream = () => {
    streams++;
    return {getTracks: () => [{stop() { streams--; }}]};
  };
  const window = {
    setTimeout, clearTimeout, setInterval, clearInterval, addEventListener() {}, removeEventListener() {},
    SpeechRecognition() {native++; throw Error("wrong recognizer");},
  };
  const module = {exports:{}};
  const context = {
    module, exports: module.exports, window, MediaRecorder: Recorder,
    navigator: {mediaDevices:{getUserMedia: () => deferMic ? new Promise(resolve => {releaseMic = () => resolve(getStream());}) : Promise.resolve(getStream())}},
    DOMException, AbortController, AbortSignal, Blob, File, FormData,
    fetch: async (url, options) => {
      requests.push({url, method:options.method || "GET"});
      if (options.method !== "POST") return Response.json({ready});
      posts.push(options);
      if (deferResponse) await new Promise(resolve => {respond = resolve;});
      return Response.json({text:"  добавленный    текст  "});
    },
    require: name => {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return {jsx, jsxs:jsx,Fragment: "fragment"};
      if (name === "lucide-react") return {};
      if (name === "./spinner") return {Spinner: "span"};
      if (name === "sonner") return {toast};
      if (name === "@/lib/lang") return {useLang: () => "ru"};
      if (name === "@/lib/utils") return {cn: (...args) => args.filter(Boolean).join(" ")};
      throw Error(name);
    },
  };
  vm.runInNewContext(compiled, context);
  const {MicButton} = module.exports;
  const render = () => {
    cursor = 0;
    const el = MicButton({value:draft, onChange:value => {draft=value;}, onBusy:value => {busy=value;}, circle:true});
    while (effects.length) effects.shift()();
    return el;
  };
  const phase = () => render().props["data-dictation"];
  const click = () => render().props.children[0].props.onClick();
  const cancel = () => {
    const group = render().props.children[1];
    group.props.children[1].props.onClick();
  };
  const unmount = () => cleanups.forEach(fn => fn?.());
  return {
    click, cancel, phase, unmount, releaseMic: () => releaseMic?.(), respond: () => respond?.(), exports: module.exports,
    setDraft: value => {draft=value; render();}, get draft(){return draft;}, get busy(){return busy;}, get streams(){return streams;},
    get requests(){return requests;}, get posts(){return posts;}, get errors(){return errors;}, get native(){return native;},
  };
}

test("record against configured S2T once, append latest draft including line breaks, no browser speech", async () => {
  const harness = fakeComponent();
  try {
    assert.equal(harness.phase(), "idle");
    harness.click();
    assert.equal(harness.phase(), "request");
    await tick();
    assert.equal(harness.phase(), "rec");
    assert.equal(harness.busy, true);
    assert.equal(harness.streams, 1);
    assert.equal(harness.posts.length, 0);
    harness.setDraft("Черновик\nправка");
    harness.click();
    await tick();
    assert.equal(harness.phase(), "idle");
    assert.equal(harness.draft, "Черновик\nправка добавленный текст");
    assert.equal(harness.busy, false);
    assert.equal(harness.streams, 0);
    assert.equal(harness.native, 0);
    assert.deepEqual(harness.requests, [{url:"/api/transcribe", method:"GET"}, {url:"/api/transcribe", method:"POST"}]);
    assert.equal(harness.posts[0].body.get("file").name, "dictation.ogg");
  } finally { harness.unmount(); }
});

test("discard recording, late permission or pending provider response", async () => {
  const recorder = fakeComponent();
  try {
    recorder.click();
    await tick();
    recorder.cancel();
    await tick();
    assert.equal(recorder.phase(), "idle");
    assert.equal(recorder.posts.length, 0);
    assert.equal(recorder.streams, 0);
    assert.equal(recorder.draft, "Черновик\n");
  } finally { recorder.unmount(); }

  const permission = fakeComponent({deferMic:true});
  try {
    permission.click();
    await tick();
    assert.equal(permission.phase(), "request");
    permission.cancel();
    permission.releaseMic();
    await tick();
    assert.equal(permission.streams, 0);
    assert.equal(permission.posts.length, 0);
  } finally { permission.unmount(); }

  const response = fakeComponent({deferResponse:true});
  try {
    response.click();
    await tick();
    response.click();
    await tick();
    assert.equal(response.phase(), "work");
    assert.equal(response.posts.length, 1);
    response.cancel();
    response.respond();
    await tick();
    assert.equal(response.phase(), "idle");
    assert.equal(response.draft, "Черновик\n");
    assert.equal(response.streams, 0);
  } finally { response.unmount(); }
});

test("unconfigured service does not activate microphone", async () => {
  const harness = fakeComponent({ready:false});
  try {
    harness.click();
    await tick();
    assert.equal(harness.phase(), "idle");
    assert.equal(harness.streams, 0);
    assert.equal(harness.posts.length, 0);
    assert.equal(harness.errors.length, 1);
    assert.equal(harness.busy, false);
  } finally { harness.unmount(); }
});
