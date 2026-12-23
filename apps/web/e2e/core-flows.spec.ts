import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

async function register(page: Page, name: string, email: string) {
  await page.goto('/register')
  await page.getByLabel('Display name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('e2e-password-123')
  const responsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/v1/auth/sign-up') && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Register' }).click()
  const response = await responsePromise
  expect(response.status()).toBe(201)
  const body = await response.json()
  return body.user as { username: string; name: string }
}

async function createPost(page: Page, content: string) {
  await page.goto('/')
  await page.getByLabel('Post').fill(content)
  await page.getByRole('button', { name: 'Post' }).click()
  await expect(page.getByText(content, { exact: true })).toBeVisible()
}

test('registration, post, follow, feed, search, login and logout work in a browser', async ({ browser, page }) => {
  const alice = await register(page, `E2E Alice ${suffix}`, `e2e-alice-${suffix}@example.test`)
  const alicePost = `E2E Alice post ${suffix}`
  await createPost(page, alicePost)

  const bobContext: BrowserContext = await browser.newContext()
  const bobPage = await bobContext.newPage()
  const bob = await register(bobPage, `E2E Bob ${suffix}`, `e2e-bob-${suffix}@example.test`)
  const bobPost = `E2E Bob post ${suffix}`
  await createPost(bobPage, bobPost)
  await bobContext.close()

  await page.goto(`/profile/${bob.username}`)
  await page.getByRole('main').getByRole('button', { name: 'Follow' }).click()
  await expect(page.getByRole('button', { name: 'Following' })).toBeVisible()
  await page.goto('/')
  await expect(page.getByText(bobPost, { exact: true })).toBeVisible()

  await page.goto('/search')
  await page.getByLabel('Search').fill(bob.username)
  await expect(page.getByText(bob.name, { exact: true })).toBeVisible()

  await page.goto('/logout')
  await page.getByRole('button', { name: 'Logout' }).click()
  await expect(page.getByText('You are signed out.')).toBeVisible()
  await page.goto('/login')
  await page.getByLabel('Email').fill(`e2e-alice-${suffix}@example.test`)
  await page.getByLabel('Password').fill('e2e-password-123')
  const loginResponse = page.waitForResponse((response) =>
    response.url().includes('/api/v1/auth/sign-in') && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Login' }).click()
  expect((await loginResponse).status()).toBe(200)
  await expect(page).toHaveURL(/\/$/)
  expect(alice.username).toBeTruthy()
})

test('registration and authenticated home have no serious WCAG 2.1 A/AA violations', async ({ page }) => {
  await page.goto('/register')
  let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact ?? ''))).toEqual([])

  await register(page, `A11y User ${suffix}`, `e2e-a11y-${suffix}@example.test`)
  await page.goto('/')
  results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact ?? ''))).toEqual([])
})

test('local authenticated feed and post API meet the smoke load baseline', async ({ page }) => {
  await register(page, `Load User ${suffix}`, `e2e-load-${suffix}@example.test`)

  const postDurations: number[] = []
  for (let index = 0; index < 5; index += 1) {
    const started = performance.now()
    const response = await page.request.post('http://127.0.0.1:5183/api/v1/posts', {
      data: { content: `E2E load ${suffix} post ${index}` },
    })
    postDurations.push(performance.now() - started)
    expect(response.status()).toBe(201)
  }

  const feedDurations = await Promise.all(Array.from({ length: 10 }, async () => {
    const started = performance.now()
    const response = await page.request.get('http://127.0.0.1:5183/api/v1/posts?scope=feed')
    expect(response.status()).toBe(200)
    return performance.now() - started
  }))
  const p95 = (values: number[]) => {
    values.sort((a, b) => a - b)
    return values[Math.ceil(values.length * 0.95) - 1] ?? 0
  }

  expect(p95(postDurations), 'post creation p95 should stay under 2 seconds locally').toBeLessThan(2_000)
  expect(p95(feedDurations), 'feed read p95 should stay under 2 seconds locally').toBeLessThan(2_000)
})
