import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/test";
import { loadPage, expectPageTitle, routes } from "../helpers/app";

/**
 * Settings → About: what the running build is, reached from the sidebar's version chip
 * or its Settings item. Version values arrive through `env-config.js`, stubbed per test.
 */

const COMMIT = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

// Stands in for the file the container renders at startup.
const serveConfig = (page: Page, settings: Record<string, string>) =>
  page.route("**/env-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.environmentVariables = ${JSON.stringify(settings)};`,
    }),
  );

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test("settings: the version chip opens About, which shows and copies the release", async ({
  page,
  context,
  browserName,
}) => {
  // Firefox grants clipboard access to tests without a permission.
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await serveConfig(page, { VERSION: "v2026.11.1", COMMIT });

  await test.step("1. the chip shows the release and opens About", async () => {
    await loadPage(page, routes.agents, { title: "Agents" });
    const chip = page.getByTestId("sidebar-version-chip");
    await expect(chip).toHaveText("2026.11.1");
    await expect(chip).toHaveAccessibleName("Version 2026.11.1");

    await chip.click();
    await expect(page).toHaveURL(/\/settings\?tab=about$/);
    await expectPageTitle(page, "Settings");
    await expect(page.getByTestId("sidebar-settings")).toHaveAttribute("aria-current", "page");
  });

  await test.step("2. About shows the version, the linked commit and release notes", async () => {
    await expect(page.getByTestId("about-build")).toHaveText("Version Information");
    await expect(page.getByTestId("about-version-value")).toHaveText("2026.11.1");
    await expect(page.getByTestId("about-commit-value")).toHaveText(COMMIT);
    const commitLink = page.getByTestId("about-commit-value").getByRole("link");
    await expect(commitLink).toHaveAttribute(
      "href",
      `https://github.com/kagent-dev/kagent/commit/${COMMIT}`,
    );
    await expect(commitLink).toHaveAttribute("target", "_blank");
    await expect(commitLink).toHaveAttribute("rel", "noopener noreferrer");

    const notes = page.getByRole("link", { name: "View release notes (opens in a new tab)" });
    await expect(notes).toHaveAttribute("data-testid", "about-release-notes-link");
    await expect(notes).toHaveAttribute(
      "href",
      "https://github.com/kagent-dev/kagent/releases/tag/v2026.11.1",
    );
    await expect(notes).toHaveAttribute("target", "_blank");
    await expect(notes).toHaveAttribute("rel", "noopener noreferrer");
    await expect(page.getByTestId("about").getByTestId("about-release-notes-link")).toHaveCount(0);
    // Below the card, not inside it.
    const card = await page.getByTestId("about").boundingBox();
    const button = await notes.boundingBox();
    expect(button!.y).toBeGreaterThanOrEqual(card!.y + card!.height);
  });

  await test.step("3. the copy buttons put the exact values on the clipboard", async () => {
    await page.getByRole("button", { name: "Copy commit" }).click();
    await expect.poll(() => clipboard(page)).toBe(COMMIT);

    await page.getByRole("button", { name: "Copy version" }).click();
    await expect.poll(() => clipboard(page)).toBe("2026.11.1");
  });
});

test("settings: a local build shows the commit and no release notes", async ({ page }) => {
  await serveConfig(page, { VERSION: "dev", COMMIT });
  await loadPage(page, routes.agents, { title: "Agents" });

  const chip = page.getByTestId("sidebar-version-chip");
  await expect(chip).toHaveText("a1b2c3d");
  await expect(chip).toHaveAccessibleName(`Version ${COMMIT} (local build)`);

  // Keyboard reaches the chip, and Enter opens About.
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings\?tab=about$/);

  await expect(page.getByTestId("about-build")).toHaveText("Version Information");
  await expect(page.getByTestId("about-version-value")).toHaveText("Local");
  await expect(page.getByRole("button", { name: "Copy version" })).toHaveCount(0);
  await expect(page.getByTestId("about-commit-value")).toHaveText(COMMIT);
  await expect(page.getByTestId("about-commit-value").locator("a")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy commit" })).toBeVisible();
  await expect(page.getByTestId("about-release-notes-link")).toHaveCount(0);
});

test("settings: a placeholder version reads Local and keeps its commit, unlinked", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await serveConfig(page, { VERSION: "0.0.0", COMMIT });
  await loadPage(page, "/settings?tab=about", { title: "Settings" });

  await expect(page.getByTestId("about-build")).toHaveText("Version Information");
  await expect(page.getByTestId("about-version-value")).toHaveText("Local");
  await expect(page.getByRole("button", { name: "Copy version" })).toHaveCount(0);
  await expect(page.getByTestId("about-commit-value")).toHaveText(COMMIT);
  await expect(page.getByTestId("about-commit-value").locator("a")).toHaveCount(0);
  await expect(page.getByTestId("about-release-notes-link")).toHaveCount(0);

  await page.getByRole("button", { name: "Copy commit" }).click();
  await expect.poll(() => clipboard(page)).toBe(COMMIT);
});

test("settings: a placeholder version with no commit still shows the Version row", async ({
  page,
}) => {
  await serveConfig(page, { VERSION: "0.0.0" });
  await loadPage(page, "/settings?tab=about", { title: "Settings" });

  await expect(page.getByTestId("about-version-value")).toHaveText("Local");
  await expect(page.getByTestId("about-commit")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy version" })).toHaveCount(0);
  await expect(page.getByTestId("about-release-notes-link")).toHaveCount(0);
});

test("settings: a failed copy says so on the button", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
    document.execCommand = () => false;
  });
  await serveConfig(page, { VERSION: "v2026.11.1", COMMIT });
  await loadPage(page, "/settings?tab=about", { title: "Settings" });

  const button = page.getByRole("button", { name: "Copy commit" });
  await button.click();
  await expect(button).toHaveText("Copy failed");
  await expect(button).toHaveAttribute("data-copy-failed", "true");
  await expect(button).not.toHaveAttribute("data-copied");
});

test("settings: with no version known, About says so and the sidebar shows no chip", async ({
  page,
}) => {
  await serveConfig(page, {});
  await loadPage(page, routes.agents, { title: "Agents" });
  await expect(page.getByTestId("sidebar-collapse")).toBeVisible();
  await expect(page.getByTestId("sidebar-version")).toHaveCount(0);

  // Reached from its own sidebar item, which is always there.
  await page.getByTestId("sidebar-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expectPageTitle(page, "Settings");
  await expect(page.getByTestId("settings-tabs").getByRole("tab", { name: "About" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("about-empty")).toHaveText("Version unknown.");
  await expect(page.getByTestId("about")).toHaveCount(0);
  await expect(page.getByTestId("about-build")).toHaveCount(0);
});
