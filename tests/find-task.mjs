// Locate the exact task even when the queue spans multiple pages.
export async function findTask(page, id) {
  const queue = page.locator(".tablepanel:visible");
  await queue.waitFor();
  const task = queue.getByRole("button", { name: id, exact: true });
  const previous = queue.getByRole("button", { name: "Previous page" });
  const next = queue.getByRole("button", { name: "Next page" });
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await task.isVisible()) return task;
    if (attempt) {
      const refreshed = page.locator("footer .link");
      await refreshed.click();
      await queue.locator("tbody tr").first().waitFor();
    }
    while ((await previous.isVisible()) && (await previous.isEnabled()))
      await previous.click();
    while (
      !(await task.isVisible()) &&
      (await next.isVisible()) &&
      (await next.isEnabled())
    )
      await next.click();
  }
  await task.waitFor();
  return task;
}
