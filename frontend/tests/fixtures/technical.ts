import type { Page } from '@playwright/test'

// The Scanner opens on its plain view; the technical workspace these tests cover is one click away.
export async function openTechnicalDetails(page: Page) {
  await page.getByRole('button', { name: 'Technical details (for researchers)' }).click()
}
