import { expect, test } from "@playwright/test";
import { hostOrigin, mount, projectId, serviceOrigin } from "./helpers/widget-harness";

test("ESM import and registration are safe without a browser", async () => {
  const { defineBugBeacon } = await import("../dist/index.js");
  expect(() => defineBugBeacon()).not.toThrow();
});

test("plain script registers once and embeds only the project and parent origin", async ({
  page,
}) => {
  const { requests, messages } = await mount(page);
  await page.evaluate(() => {
    const { BugBeacon } = window as unknown as {
      BugBeacon: { defineBugBeacon(): void };
    };
    BugBeacon.defineBugBeacon();
    BugBeacon.defineBugBeacon();
  });
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toHaveCount(1);
  expect(requests).toHaveLength(0);
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  expect(requests).toEqual([
    {
      url: `${serviceOrigin}/embed/${projectId}?origin=${encodeURIComponent(hostOrigin)}&embed=1`,
      referer: undefined,
    },
  ]);
  await expect
    .poll(() => messages)
    .toEqual([
      { source: "bugbeacon", protocol: 1, type: "handshake", embed: true },
      {
        source: "bugbeacon",
        protocol: 1,
        type: "theme",
        accent: "#365fe8",
        colorScheme: "light",
        labels: {
          trigger: "Report Bug",
          title: "Report a bug",
          close: "Close",
          submit: "Send report",
        },
      },
    ]);
  await expect(page.locator("iframe")).toHaveAttribute("title", "Report a bug");
});

test("Close, Escape, and reporter closure restore keyboard focus", async ({ page }) => {
  await mount(page);
  const trigger = page.getByRole("button", { name: "Report Bug", exact: true });
  const dialog = page.getByRole("dialog");
  await trigger.click();
  await expect(page.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.frameLocator("iframe").getByRole("button", { name: "Done", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("forged source, origin, protocol, and extra fields cannot close the dialog", async ({
  page,
}) => {
  await mount(page);
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await page.evaluate((origin) => {
    const source = document
      .querySelector("bug-beacon")!
      .shadowRoot!.querySelector("iframe")!.contentWindow;
    const candidates = [
      { origin, source: window, data: { type: "bugbeacon:close", version: 1 } },
      {
        origin: "https://attacker.example",
        source,
        data: { type: "bugbeacon:close", version: 1 },
      },
      { origin, source, data: { type: "bugbeacon:close", version: 2 } },
      {
        origin,
        source,
        data: { type: "bugbeacon:close", version: 1, secret: "unexpected" },
      },
      { origin, source, data: { type: "close", version: 1 } },
      { origin, source, data: null },
    ];
    for (const { source, ...init } of candidates) {
      const event = new MessageEvent("message", init);
      // Firefox rejects cross-origin sources passed to the MessageEvent constructor.
      Object.defineProperty(event, "source", { value: source });
      window.dispatchEvent(event);
    }
  }, serviceOrigin);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.frameLocator("iframe").getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("removal and reinsertion release the modal and retain one working listener", async ({
  page,
}) => {
  const { messages } = await mount(page);
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await page.evaluate(() => {
    const widget = document.querySelector("bug-beacon")!;
    widget.remove();
    document.body.append(widget);
  });
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await expect.poll(() => messages.length).toBe(4);
});

test("multiple widgets accept messages only from their own frames", async ({ page }) => {
  await mount(page, { count: 2 });
  await page.getByRole("button", { name: "Report Bug", exact: true }).nth(1).click();
  await expect(page.locator("bug-beacon").nth(0).locator("dialog")).not.toBeVisible();
  await expect(page.locator("bug-beacon").nth(1).locator("dialog")).toBeVisible();
  await page
    .locator("bug-beacon")
    .nth(1)
    .frameLocator("iframe")
    .getByRole("button", { name: "Done", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Report Bug", exact: true }).nth(1)).toBeFocused();
});

for (const endpoint of [
  "http://service.example",
  "https://user:password@service.example",
  "https://service.example/path",
  "https://service.example?token=secret",
  "https://service.example#fragment",
  "javascript:alert(1)",
  "http://localhost:3000",
]) {
  test(`rejects invalid endpoint ${endpoint}`, async ({ page }) => {
    const { requests } = await mount(page, { endpoint });
    await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toBeDisabled();
    await expect(page.getByRole("status")).toContainText("unavailable");
    expect(requests).toHaveLength(0);
  });
}

test("localhost HTTP is allowed only when the page is also localhost", async ({ page }) => {
  const { requests } = await mount(page, {
    host: "http://localhost:4100",
    endpoint: "http://localhost:4200",
  });
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  expect(requests[0].url).toBe(
    `http://localhost:4200/embed/${projectId}?origin=http%3A%2F%2Flocalhost%3A4100&embed=1`,
  );
});

test("http on 127.0.0.1 is rejected even from a localhost page", async ({ page }) => {
  const { requests } = await mount(page, {
    host: "http://localhost:4100",
    endpoint: "http://127.0.0.1:4200",
  });
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toBeDisabled();
  expect(requests).toHaveLength(0);
});

test("invalid project IDs never navigate and attribute corrections recover", async ({ page }) => {
  await mount(page);
  await page
    .locator("bug-beacon")
    .evaluate((widget) => widget.setAttribute("project-id", "../../admin"));
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toBeDisabled();
  await page
    .locator("bug-beacon")
    .evaluate((widget, id) => widget.setAttribute("project-id", id), projectId);
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toBeEnabled();
});

test("keyboard focus stays within the dialog and Escape works from the iframe", async ({
  page,
}) => {
  await mount(page);
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).not.toBeFocused();
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  const focusStates: string[] = [];
  const inputStates: boolean[] = [];
  for (let tab = 0; tab < 6; tab++) {
    await page.keyboard.press("Tab");
    focusStates.push(
      await page
        .locator("bug-beacon")
        .evaluate((widget) =>
          document.activeElement === widget ? widget.shadowRoot!.activeElement!.tagName : "outside",
        ),
    );
    inputStates.push(
      await page
        .frameLocator("iframe")
        .getByRole("textbox")
        .evaluate((input) => document.activeElement === input),
    );
  }
  expect(focusStates).not.toContain("outside");
  expect(focusStates).toContain("IFRAME");
  expect(focusStates).toContain("BUTTON");
  expect(inputStates).toContain(true);
  await page.getByRole("button", { name: "Close", exact: true }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("iframe")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Report Bug", exact: true })).toBeFocused();
});

test("configuration changes close the old form and reopen at the new endpoint", async ({
  page,
}) => {
  const { requests } = await mount(page);
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  await page
    .locator("bug-beacon")
    .evaluate((widget) => widget.setAttribute("endpoint", "https://replacement.example"));
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Report Bug", exact: true }).click();
  await expect(page.frameLocator("iframe").locator("body")).toHaveAttribute(
    "data-initialized",
    "true",
  );
  expect(new URL(requests[1].url).origin).toBe("https://replacement.example");
});
