import { writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { ANSWER_PROMPT_MARKER, MOCK_ANSWER_TITLE } from "./mockProvider";
import { settingRow } from "./settings";
import { shownCard } from "./stack";

// Temporary probe, never merged: a card listed while the window is
// minimized, covered by another window, or hidden still plays the chime, and
// what the page itself reads in each state is kept as an observation.

const sounds = (page: Page) =>
  page.evaluate(() => Number(document.documentElement.dataset.newCardSounds ?? "0"));
const visibility = (page: Page) => page.evaluate(() => document.visibilityState);

test("plays the chime while the window is minimized, covered or hidden", async ({}, testInfo) => {
  const launched = await launchApp({ withMockProvider: true });
  const observed: Record<string, unknown>[] = [];
  try {
    const { app, page } = launched;
    await page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }).click();
    await page.getByRole("tab", { name: m.panelSettingsAppearance(), exact: true }).click();
    await settingRow(page, "new-card-sound").getByRole("switch").click();
    await expect(settingRow(page, "new-card-sound").getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");

    await askFirstmate(page, `hello ${ANSWER_PROMPT_MARKER}`);
    await expect(shownCard(page, MOCK_ANSWER_TITLE)).toBeVisible();
    await expect.poll(() => sounds(page)).toBeGreaterThan(0);
    const listed = await page.evaluate(() => window.infinitary.cards.list());
    const answer = listed.find((card) => card.title === MOCK_ANSWER_TITLE);
    if (!answer) throw new Error("the first mate's answer card is not listed");
    // The cover window is a second window, so cards go to the app's own window by id.
    const mainId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.id);
    const pushCards = (cards: typeof listed) =>
      app.evaluate(
        ({ BrowserWindow }, { id, cards }) => BrowserWindow.fromId(id)?.webContents.send("inf:cards", cards),
        { id: mainId, cards },
      );
    let added = 0;
    const arrived: typeof listed = [];

    async function chimeIn(state: string) {
      const heard = await sounds(page);
      const window = await app.evaluate(({ BrowserWindow }, id) => {
        const w = BrowserWindow.fromId(id);
        return { visible: w?.isVisible(), minimized: w?.isMinimized(), focused: w?.isFocused() };
      }, mainId);
      await page.waitForTimeout(1500);
      const pageReads = await visibility(page);
      await expect
        .poll(
          async () => {
            added += 1;
            arrived.push({ ...answer!, id: `${answer!.id}-${state}-${added}`, lifecycleId: `${state}-${added}` });
            await pushCards([...listed, ...arrived]);
            return sounds(page);
          },
          { intervals: [600], timeout: 20_000 },
        )
        .toBe(heard + 1);
      observed.push({ state, platform: process.platform, window, pageReads, before: heard, after: await sounds(page) });
    }

    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.minimize(), mainId);
    await chimeIn("minimized");
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.restore(), mainId);

    await app.evaluate(({ BrowserWindow, screen }, id) => {
      const main = BrowserWindow.fromId(id)!;
      main.focus();
      const area = screen.getDisplayMatching(main.getBounds()).bounds;
      const cover = new BrowserWindow({ ...area, title: "cover", show: false, frame: false, backgroundColor: "#202020" });
      cover.loadURL("data:text/html,<title>cover</title>");
      cover.once("ready-to-show", () => {
        cover.setAlwaysOnTop(true, "screen-saver");
        cover.showInactive();
        cover.moveTop();
      });
    }, mainId);
    await chimeIn("covered");
    await app.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) if (w.getTitle() === "cover") w.destroy();
    });

    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.hide(), mainId);
    await chimeIn("hidden");
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.show(), mainId);
  } finally {
    const text = JSON.stringify(observed, null, 2);
    writeFileSync(testInfo.outputPath("hidden-chime-observations.json"), text);
    console.log(`HIDDEN-CHIME-OBSERVATIONS ${text}`);
    await launched.close();
  }
});
