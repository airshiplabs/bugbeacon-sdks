import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

export const projectId = "8ad69ca1-395f-4eca-8f64-c84225f00111";
export const serviceOrigin = "https://service.example";
export const hostOrigin = "https://host.example";
const bundle = await readFile(new URL("../../dist/bugbeacon.js", import.meta.url), "utf8");

function embedDocument(host: string, mode: "protocol" | "quiet"): string {
  const target = JSON.stringify(host);
  return `<!doctype html><html><body><label>Title<input></label><button id="hosted-close">Close</button><button id="close">Done</button><button id="send">Send</button><script>
    window.addEventListener('message', event => {
      if (event.origin === ${target} && event.source === parent) {
        window.recordMessage(event.data);
        if (event.data && event.data.type === 'handshake' && event.data.embed === true) {
          document.body.dataset.initialized = 'true';
          document.querySelector('#hosted-close').hidden = true;
        }
      }
    });
    ${
      mode === "quiet"
        ? ""
        : `parent.postMessage({ source: 'bugbeacon', protocol: 1, type: 'ready' }, ${target});
    parent.postMessage({ source: 'bugbeacon', protocol: 1, type: 'resize', height: 480 }, ${target});`
    }
    document.querySelector('#close').onclick = () => parent.postMessage({ source: 'bugbeacon', protocol: 1, type: 'close-request' }, ${target});
    document.querySelector('#send').onclick = () => parent.postMessage({ source: 'bugbeacon', protocol: 1, type: 'submitted' }, ${target});
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') parent.postMessage({ source: 'bugbeacon', protocol: 1, type: 'close-request' }, ${target});
    });
  </script></body></html>`;
}

export async function mount(
  page: Page,
  options: {
    endpoint?: string;
    host?: string;
    count?: number;
    mode?: "protocol" | "quiet";
    embed?: "load" | "abort";
    attributes?: string;
  } = {},
) {
  const host = options.host ?? hostOrigin;
  const endpoint = options.endpoint ?? serviceOrigin;
  const mode = options.mode ?? "protocol";
  const attributes = options.attributes ?? "";
  const messages: unknown[] = [];
  const requests: { url: string; referer?: string }[] = [];
  await page.exposeFunction("recordMessage", (data: unknown) => messages.push(data));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/embed/sibling") {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body data-posted="close-request"><script>
          parent.postMessage({ source: "bugbeacon", protocol: 1, type: "close-request" }, ${JSON.stringify(host)});
        </script></body></html>`,
      });
      return;
    }
    if (url.pathname.startsWith("/embed/")) {
      requests.push({ url: request.url(), referer: request.headers().referer });
      if (options.embed === "abort") {
        await route.abort();
        return;
      }
      await route.fulfill({
        contentType: "text/html",
        body: embedDocument(host, mode),
      });
    } else {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body><button>Before widget</button>${Array.from({ length: options.count ?? 1 }, () => `<bug-beacon project-id="${projectId}" endpoint="${endpoint}" ${attributes}></bug-beacon>`).join("")}<button>After widget</button></body></html>`,
      });
    }
  });
  await page.goto(`${host}/private/path?session=do-not-send#private-fragment`);
  await page.addScriptTag({ content: bundle });
  return { messages, requests };
}
