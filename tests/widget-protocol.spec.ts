import { expect, test } from "@playwright/test";
import { mount, serviceOrigin } from "./helpers/widget-harness";

test("protocol handshake hides the hosted close, themes, and resizes", async ({ page }) => {
  const { messages, requests } = await mount(page, {
    mode: "protocol",
    attributes:
      'accent="#A1B2C3" color-scheme="dark" label="Found a bug" heading="Tell us" close-label="Dismiss" submit-label="Send it"',
  });
  const trigger = page.getByRole("button", { name: "Found a bug", exact: true });
  await trigger.click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await expect(
    page.frameLocator("iframe").getByRole("button", { name: "Close", exact: true }),
  ).toBeHidden();
  await expect(page.getByRole("button", { name: "Dismiss", exact: true })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Tell us" })).toBeVisible();
  expect(requests[0]?.url).toContain("embed=1");
  expect(requests[0]?.url).not.toContain("accent");
  expect(requests[0]?.url).not.toContain("color-scheme");
  await expect
    .poll(() => messages)
    .toEqual([
      { source: "bugbeacon", protocol: 1, type: "handshake", embed: true },
      {
        source: "bugbeacon",
        protocol: 1,
        type: "theme",
        accent: "#a1b2c3",
        colorScheme: "dark",
        labels: { trigger: "Found a bug", title: "Tell us", close: "Dismiss", submit: "Send it" },
      },
    ]);
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "480px");
  const surface = await page.locator("bug-beacon").evaluate((widget) => {
    const dialog = widget.shadowRoot!.querySelector("dialog")!;
    return getComputedStyle(dialog).backgroundColor;
  });
  expect(surface).toBe("rgb(18, 26, 39)");
});

test("theme updates after ready are sent again and invalid accents stay default", async ({
  page,
}) => {
  const { messages } = await mount(page, { mode: "protocol", attributes: 'accent="red"' });
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await expect
    .poll(() => messages[1])
    .toMatchObject({
      type: "theme",
      accent: "#365fe8",
      colorScheme: "light",
    });
  await page.locator("bug-beacon").evaluate((widget) => {
    widget.setAttribute("accent", "#112233");
    widget.setAttribute("color-scheme", "dark");
  });
  await expect.poll(() => messages.length).toBe(3);
  expect(messages[2]).toMatchObject({
    type: "theme",
    accent: "#112233",
    colorScheme: "dark",
  });
});

test("close-request closes and submitted leaves the dialog open", async ({ page }) => {
  await mount(page, { mode: "protocol" });
  const trigger = page.getByRole("button", { name: "Report Bug", exact: true });
  await trigger.click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await page.frameLocator("iframe").getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Report submitted.");
  await page.frameLocator("iframe").getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("forged protocol messages cannot close or resize", async ({ page }) => {
  await mount(page, { mode: "protocol" });
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "480px");
  await page.evaluate((service) => {
    const source = document
      .querySelector("bug-beacon")!
      .shadowRoot!.querySelector("iframe")!.contentWindow;
    const candidates = [
      {
        origin: service,
        source: window,
        data: { source: "bugbeacon", protocol: 1, type: "close-request" },
      },
      {
        origin: "https://attacker.example",
        source,
        data: { source: "bugbeacon", protocol: 1, type: "close-request" },
      },
      {
        origin: service,
        source,
        data: { source: "bugbeacon", protocol: 2, type: "close-request" },
      },
      {
        origin: service,
        source,
        data: { source: "bugbeacon", protocol: 1, type: "close-request", extra: true },
      },
      {
        origin: "https://attacker.example",
        source,
        data: { source: "bugbeacon", protocol: 1, type: "resize", height: 120 },
      },
      {
        origin: service,
        source,
        data: { source: "bugbeacon", protocol: 1, type: "resize", height: 120, extra: true },
      },
      { origin: "null", source, data: { source: "bugbeacon", protocol: 1, type: "close-request" } },
    ];
    for (const { source: frame, ...init } of candidates) {
      const event = new MessageEvent("message", init);
      Object.defineProperty(event, "source", { value: frame });
      window.dispatchEvent(event);
    }
  }, serviceOrigin);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "480px");
});

test("dialog closes from the shell when the iframe never loads", async ({ page }) => {
  await mount(page, { embed: "abort" });
  const trigger = page.getByRole("button", { name: "Report Bug", exact: true });
  const dialog = page.getByRole("dialog");
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Close", exact: true })).toHaveCount(1);
  await expect(page.locator("iframe")).toHaveCount(1);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("a sibling window on the endpoint origin cannot close the dialog", async ({ page }) => {
  await mount(page, { mode: "protocol" });
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.locator("bug-beacon").frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await page.evaluate((service) => {
    const frame = document.createElement("iframe");
    frame.id = "sibling-frame";
    frame.src = `${service}/embed/sibling`;
    document.body.append(frame);
  }, serviceOrigin);
  await expect(page.frameLocator("#sibling-frame").locator("body")).toHaveAttribute(
    "data-posted",
    "close-request",
  );
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("protocol 2 and 0.1.0 close messages do not close the dialog", async ({ page }) => {
  await mount(page, { mode: "protocol" });
  const trigger = page.getByRole("button", { name: "Report Bug", exact: true });
  await trigger.click();
  await expect(page.locator("bug-beacon").frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  const post = (data: unknown) =>
    page.evaluate((payload) => {
      const source = document
        .querySelector("bug-beacon")!
        .shadowRoot!.querySelector("iframe")!.contentWindow;
      const event = new MessageEvent("message", { origin: payload.origin, data: payload.data });
      Object.defineProperty(event, "source", { value: source });
      window.dispatchEvent(event);
    }, data);
  await post({
    origin: serviceOrigin,
    data: { source: "bugbeacon", protocol: 2, type: "close-request" },
  });
  await expect(page.getByRole("dialog")).toBeVisible();
  await post({ origin: serviceOrigin, data: { type: "bugbeacon:close", version: 1 } });
  await expect(page.getByRole("dialog")).toBeVisible();
  await post({
    origin: serviceOrigin,
    data: { source: "bugbeacon", protocol: 1, type: "close-request" },
  });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("resize waits for the handshake and short heights are raised to 100px", async ({ page }) => {
  const { messages } = await mount(page, { mode: "quiet" });
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.locator("iframe")).toBeVisible();
  const post = (data: unknown) =>
    page.evaluate(
      (payload) => {
        const source = document
          .querySelector("bug-beacon")!
          .shadowRoot!.querySelector("iframe")!.contentWindow;
        const event = new MessageEvent("message", { origin: payload.origin, data: payload.data });
        Object.defineProperty(event, "source", { value: source });
        window.dispatchEvent(event);
      },
      { origin: serviceOrigin, data },
    );
  await post({ source: "bugbeacon", protocol: 1, type: "resize", height: 40 });
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "");
  await post({ source: "bugbeacon", protocol: 1, type: "ready" });
  await expect.poll(() => messages[0]).toMatchObject({ type: "handshake", embed: true });
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "100px");
  await post({ source: "bugbeacon", protocol: 1, type: "resize", height: 480 });
  await expect(page.locator("iframe")).toHaveJSProperty("style.height", "480px");
});

test("mobile dialog keeps Close visible without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mount(page);
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  const close = await page.getByRole("button", { name: "Close", exact: true }).boundingBox();
  expect(close).not.toBeNull();
  expect(close!.x).toBeGreaterThanOrEqual(0);
  expect(close!.x + close!.width).toBeLessThanOrEqual(320);
  expect(close!.y + close!.height).toBeLessThanOrEqual(568);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
