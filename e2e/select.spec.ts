import { expect, test } from "@playwright/test";

// Dropdowns in forms are Radix selects. A picked choice must be what the form
// submits, and a required dropdown left empty must keep focus on the visible
// field, not on Radix's hidden native select. The contact form is public and
// is never completed here (a valid submit would email the team).

const topic = (page: import("@playwright/test").Page) =>
  page.getByRole("combobox", { name: "What it’s about" });

test("the chosen dropdown value is what the form submits", async ({ page }) => {
  await page.goto("/contact");
  await topic(page).click();
  await page.getByRole("option", { name: "A question" }).click();
  await expect(topic(page)).toHaveText("A question");
  await expect(page.locator('select[name="topic"]')).toHaveValue("question");
});

test("a required dropdown left empty keeps focus on the field", async ({
  page,
}) => {
  await page.goto("/contact");
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Email address").fill("test@example.com");
  await page
    .getByLabel("Your message")
    .fill("A short question about a campaign brief and its timing.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(topic(page)).toBeFocused();
});
