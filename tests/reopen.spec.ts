import { expect, test } from "@playwright/test";

test("reopening before the queued close event keeps one frame and focus guard", async ({
  page,
}) => {
  await page.route("https://host.example/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<bug-beacon endpoint="https://service.example" project-id="8ad69ca1-395f-4eca-8f64-c84225f00111"></bug-beacon>',
    }),
  );
  await page.route("https://service.example/**", (route) => route.fulfill({ body: "" }));
  await page.goto("https://host.example/");
  await page.addScriptTag({ path: "dist/bugbeacon.js" });
  await page.locator(".trigger").click();
  await expect(page.locator("iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-forms allow-same-origin",
  );
  await page.locator("dialog").evaluate(async (dialog: HTMLDialogElement) => {
    const closed = new Promise<void>((resolve) =>
      dialog.addEventListener("close", () => resolve(), { once: true }),
    );
    dialog.close();
    (dialog.getRootNode() as ShadowRoot).querySelector<HTMLButtonElement>(".trigger")!.click();
    await closed;
  });
  expect(await page.locator("iframe").count()).toBe(1);
  await expect(page.locator(".focus-guard")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".trigger")).toBeFocused();
  await expect(page.locator("iframe")).toHaveCount(0);
});
