import { test, expect, type Page } from '@playwright/test';
async function layout(page: Page) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const element of await page.locator('main button:visible,main a:visible,main select:visible,input[type=search]:visible').all()) {
        const box = await element.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.width).toBeGreaterThanOrEqual(44);
        if(!await element.isDisabled()){await element.focus();expect(await element.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe('solid');}
    }
    for (const input of await page.locator('main input[type=search],main input[type=text],main select').all())
        await expect(input).toHaveCSS('font-size', '16px');
}
test('selective catalog and paged preparation keep keys absent through trusted start and support retry', async ({ page }, info) => {
    const payloads: Promise<string>[] = [];
    page.on('response', r => { if (/html|x-component|json|javascript/.test(r.headers()['content-type'] ?? ''))
        payloads.push(r.text().catch(() => '')); });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Scegli una categoria' })).toBeVisible();
    await layout(page);
    const category=page.locator('main a[href="/catalogo/categorie/conjugation"]');
    await expect(category).toHaveAccessibleName('Coniugazioni verbali');
    await category.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Coniugazioni verbali');
    await page.getByRole('link', { name: /Gruppo 1.*30 domande/ }).click();
    await expect(page.getByRole('button', { name: 'Inizia il test' })).toBeEnabled();
    const verbs = page.getByRole('group', { name: 'Verbi', exact: true });
    await verbs.getByRole('checkbox', { name: 'Tutti', exact: true }).uncheck();
    await verbs.getByRole('checkbox', { name: 'andare', exact: true }).check();
    await expect(page.getByRole('button', { name: 'Inizia il test' })).toBeEnabled();
    await layout(page);
    await page.screenshot({ path: info.outputPath('selective-prepare.png'), fullPage: true });
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    await page.route('**/api/attempts/start',async route=>{await held;await route.continue();});
    const start = page.waitForResponse(r => r.url().endsWith('/api/attempts/start'));
    await page.getByRole('button', { name: 'Inizia il test' }).click();
    await expect(verbs.getByRole('checkbox',{name:'andare',exact:true})).toBeDisabled();
    release();
    const body = await (await start).json();
    expect(body.questions).toHaveLength(6);
    expect(new Set(body.questions.map((q: {
        metadata: {
            person: string;
        };
    }) => q.metadata.person)).size).toBe(6);
    expect((await Promise.all(payloads)).join('\n')).not.toMatch(/accepted_answers|correct_option_id|IIP_PRIVATE|version_id|content_hash/);
    for (let n = 0; n < 6; n++) {
        await page.getByRole('textbox').fill('errore');
        if (n < 5)
            await page.getByRole('button', { name: 'Successiva', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Correggi il test', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Riprova', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Riprova', exact: true }).click();
    await expect(page.getByRole('textbox')).toHaveValue('');
    await layout(page);
});
test('study reveals only selected verb and tenses and retains block correction and retry', async ({ page }, info) => {
    await page.goto('/studia/coniugazioni');
    await page.getByLabel('Verbo', { exact: true }).selectOption('andare');
    await page.locator('summary').filter({hasText:'tempi selezionati'}).click();
    await page.getByRole('checkbox', { name: 'presente', exact: true }).check();
    await page.getByRole('button', { name: 'Studia i tempi selezionati' }).click();
    const table = page.getByRole('region', { name: 'presente', exact: true });
    await expect(table.getByRole('textbox')).toHaveCount(6);
    await layout(page);
    await table.getByRole('textbox').first().fill('errore');
    await table.getByRole('button', { name: 'Verifica e mostra le risposte' }).click();
    await expect(table.getByRole('button', { name: 'Riprova' })).toBeFocused();
    await expect(table.getByText('(errore)', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('selective-study.png'), fullPage: true });
    await table.getByRole('button', { name: 'Riprova' }).click();
    await expect(table.getByRole('textbox').first()).toBeFocused();
    await expect(table.getByRole('textbox').first()).toHaveValue('');
});
