"""Browser tests for Overfit Lab v3 (headless Chrome via Playwright).

Usage:  python3 -m http.server 8765 &   then   python3 tests/e2e.py [base_url]
Covers every view, every preset, selection-metric change, price and variant uploads,
empty and malformed data, the lockbox flow (preview, opening, re-opening, contamination),
alternate universes with cancellation, the null replay, the red-team attack, the
mistake simulator, protocol freezing and deviation detection, the search declaration,
auditor mode with a reproducibility check, the command palette, replay, the parameter
landscape views, regimes, experiment reproduction, report generation and export,
dark/light themes, and widths from 320 px to desktop. Fails on any console error.
"""
import sys, asyncio
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/index.html'
VIEWS = ['dashboard', 'replay', 'selection', 'chance', 'landscape', 'redteam', 'regimes', 'costs', 'metrics', 'lockbox', 'budget', 'protocol', 'audit', 'setup', 'fool', 'experiments', 'report', 'method']
RUNS = "(+document.body.dataset.runs || 0)"
results = {}

def check(name, cond, detail=''):
    results[name] = bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (' — ' + str(detail)[:160] if detail else ''))

async def runs(pg): return await pg.evaluate(RUNS)
async def wait_run(pg, prev=0):
    await pg.wait_for_function(f"{RUNS} > {prev}", timeout=120000); await pg.wait_for_timeout(200)
async def go(pg, v, t=400):
    await pg.evaluate(f"location.hash='#{v}'"); await pg.wait_for_timeout(t)
async def status(pg): return await pg.text_content('#statusText')
async def wait_status(pg, rx, timeout=180000):
    await pg.wait_for_function(f"/{rx}/.test(document.getElementById('statusText').textContent)", timeout=timeout)

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900})
        await ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        pg = await ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(BASE); await wait_run(pg)
        check('initial analysis completes', (await status(pg)).startswith('COMPLETED'), await status(pg))
        for v in VIEWS:
            await go(pg, v, 900 if v == 'fool' else 300)
            check(f'view {v} renders', await pg.evaluate(f"!document.getElementById('v-{v}').hidden && document.getElementById('v-{v}').innerText.length > 80"))
        # pipeline stage inspection
        await go(pg, 'dashboard'); await pg.click('#pipe button[data-k="adjust"]')
        check('pipeline stage opens its detail', 'SELECTION ADJ.' in await pg.text_content('#stage'))
        # presets
        await go(pg, 'setup')
        n = await pg.eval_on_selector_all('#presets .chip', 'e => e.length')
        for i in range(n):
            prev = await runs(pg); await pg.click(f'#presets .chip[data-i="{i}"]'); await wait_run(pg, prev)
            check(f'preset {i + 1}: ' + await pg.text_content(f'#presets .chip[data-i="{i}"]'), (await status(pg)).startswith('COMPLETED'), await pg.text_content('#vpill'))
        prev = await runs(pg); await pg.select_option('#metric', 'sortino'); await wait_run(pg, prev)
        check('selection by Sortino', 'Sortino' in await pg.text_content('#qa'))
        prev = await runs(pg); await pg.select_option('#metric', 'sharpe'); await wait_run(pg, prev)
        # uploads
        for src in ['prices', 'variants']:
            await pg.click(f'#src button[data-v="{src}"]'); await pg.wait_for_timeout(900)
            prev = await runs(pg); await pg.click('#sample'); await wait_run(pg, prev)
            check(f'{src} upload analyses', (await status(pg)).startswith('COMPLETED'), await status(pg))
        await go(pg, 'landscape'); check('variants: landscape explains absence', await pg.is_visible('#lsNone'))
        await go(pg, 'regimes'); check('variants: regimes explain absence', await pg.is_visible('#rgNone'))
        await go(pg, 'setup')
        await pg.fill('#paste', ''); await pg.wait_for_timeout(1300)
        check('empty data handled', 'add a CSV' in await status(pg), await status(pg))
        await pg.click('#src button[data-v="prices"]'); await pg.wait_for_timeout(500)
        await pg.fill('#paste', 'date,close\n2020-01-01,5\n2020-01-01,5\n2020-01-03,-1\n2020-01-06,4\n'); await pg.wait_for_timeout(1600)
        dq = await pg.text_content('#dq')
        check('duplicate and negative prices refused with reasons', 'Duplicate' in dq and 'negative' in dq, dq)
        await pg.fill('#paste', 'nonsense ;;; "unterminated\n\n'); await pg.wait_for_timeout(1300)
        check('garbage text does not crash', 'FAILED' in await status(pg) or 'CANCELLED' in await status(pg), await status(pg))
        prev = await runs(pg); await pg.click('#src button[data-v="synthetic"]'); await wait_run(pg, prev)
        prev = await runs(pg); await pg.click('#presets .chip[data-i="1"]'); await wait_run(pg, prev)
        # protocol: freeze, then deviate
        await go(pg, 'protocol')
        await pg.fill('#prHyp', 'Slow trend-following has a positive Sharpe after 2 bps.')
        await pg.click('#prFreeze'); await pg.wait_for_timeout(400)
        check('protocol frozen with an ID and hash', 'PR-' in await pg.text_content('#prHead'))
        check('matching research shows no deviation', 'matches the frozen protocol' in await pg.text_content('#prNote'), await pg.text_content('#prNote'))
        await go(pg, 'setup'); prev = await runs(pg); await pg.select_option('#metric', 'calmar'); await wait_run(pg, prev)
        await go(pg, 'protocol')
        cmp = await pg.text_content('#prCmp')
        check('changed selection metric is flagged against the protocol', 'Selection metric' in cmp and '✗ changed' in cmp, cmp[:200])
        await go(pg, 'audit')
        check('audit fails on protocol deviation', await pg.text_content('#avV') == 'FAIL', await pg.text_content('#avWhy'))
        await go(pg, 'setup'); prev = await runs(pg); await pg.select_option('#metric', 'sharpe'); await wait_run(pg, prev)
        # search declaration
        await go(pg, 'budget'); await pg.fill('#d-families', '3'); await pg.fill('#d-extraVariants', '40'); await pg.click('#declSave'); await pg.wait_for_timeout(300)
        check('declared search widens the budget', '×3' in await pg.text_content('#bud') and 'upper bound' in await pg.text_content('#budT'))
        # auditor mode and reproducibility
        await pg.click('.mode button[data-mode="auditor"]'); await pg.wait_for_timeout(300)
        check('auditor mode opens the audit', await pg.evaluate("location.hash") == '#audit')
        await pg.click('#auRepro'); await pg.wait_for_function("/Reproduced|different/.test(document.getElementById('auMsg').textContent)", timeout=60000)
        check('reproducibility verified', 'Reproduced exactly' in await pg.text_content('#auMsg'), await pg.text_content('#auMsg'))
        check('audit verdict shown', await pg.text_content('#avV') in ('PASS', 'CONDITIONAL', 'FAIL'), await pg.text_content('#avV'))
        await pg.click('.mode button[data-mode="researcher"]')
        # lockbox: preview, open, contamination by a later search, second opening
        await go(pg, 'lockbox')
        check('lockbox preview shows metadata only', 'Preview' in await pg.text_content('#lockres') and 'Sharpe' not in await pg.text_content('#lockres'))
        prev = await runs(pg); await pg.click('#openLock'); await pg.click('#dlgOk'); await wait_run(pg, prev)
        check('lockbox opens once', 'LOCKBOX SHARPE' in await pg.text_content('#lockres') and 'OPENED ONCE' in await pg.text_content('#lockstate'), await pg.text_content('#lockstate'))
        await go(pg, 'setup'); prev = await runs(pg); await pg.select_option('#family', 'tsmom'); await wait_run(pg, prev)
        await go(pg, 'lockbox')
        st = await pg.text_content('#checks')
        check('search after the lockbox was seen is flagged', 'Searched after the lockbox was seen' in st, st[:200])
        prev = await runs(pg); await pg.click('#openLock'); await pg.click('#dlgOk'); await wait_run(pg, prev)
        check('second opening is flagged', 'REUSED' in await pg.text_content('#lockstate') or 'after the lockbox' in await pg.text_content('#checks'), await pg.text_content('#lockstate'))
        await go(pg, 'setup'); prev = await runs(pg); await pg.select_option('#family', 'macross'); await wait_run(pg, prev)
        # alternate universes: cancel, then run
        await go(pg, 'chance'); await pg.select_option('#uSims', '50000'); await pg.select_option('#uDist', 't4')
        await pg.click('#uRun'); await pg.wait_for_timeout(700)
        check('long job shows RUNNING and a cancel button', (await status(pg)).startswith('RUNNING') and await pg.is_visible('#cancel'), await status(pg))
        await pg.click('#cancel'); await pg.wait_for_timeout(300)
        check('cancellation reported', (await status(pg)).startswith('CANCELLED'), await status(pg))
        await pg.select_option('#uSims', '10000'); await pg.select_option('#uDist', 'normal'); await pg.click('#uRun')
        await wait_status(pg, 'COMPLETED · 10,000 universes')
        q = await pg.text_content('#uQ')
        check('universes report P50/P90/P95/P99 and a percentile', all(k in q for k in ['P50', 'P90', 'P95', 'P99']) and 'percentile' in await pg.text_content('#uAns'))
        await pg.select_option('#nullM', '100'); await pg.click('#runNull'); await wait_status(pg, 'null research processes')
        check('null research replay runs', 'percentile' in await pg.text_content('#nullAns'))
        # red team
        await go(pg, 'redteam'); await pg.click('#rtRun'); await wait_status(pg, 'COMPLETED · red team', 240000)
        items = await pg.eval_on_selector_all('#rtList > div', 'e => e.length')
        check('red team returns twelve attacks', items == 12, items)
        # landscape views, regimes window, replay, fool
        await go(pg, 'landscape')
        for vw in ['contour', 'surface', 'heat']: await pg.click(f'#lsView button[data-v="{vw}"]'); await pg.wait_for_timeout(150)
        await pg.select_option('#lsMetric', 'oos'); await pg.wait_for_timeout(200)
        check('landscape classification shown', len(await pg.text_content('#lsClass')) > 3, await pg.text_content('#lsClass'))
        await go(pg, 'regimes'); await pg.select_option('#rollW', '252'); await pg.wait_for_timeout(300)
        check('rolling window changes', '252 periods' in await pg.text_content('#rollCap'))
        await go(pg, 'replay')
        for _ in range(6): await pg.click('#rpNext'); await pg.wait_for_timeout(120)
        check('replay reaches the final verdict', 'STEP 7 OF 7' in await pg.text_content('#rpText'))
        await go(pg, 'fool', 600); await pg.fill('#fSeed', '5'); await pg.wait_for_timeout(1500)
        await pg.evaluate("document.getElementById('fCost').value=20; document.getElementById('fCost').dispatchEvent(new Event('input'))"); await pg.wait_for_timeout(1500)
        check('mistake simulator updates with costs', 'PBO' in await pg.text_content('#fk') and '20' == await pg.text_content('#fCosto'))
        # chart hover tooltip
        await go(pg, 'dashboard', 600)
        await pg.locator('#wf').scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
        box = await pg.locator('#wf').bounding_box()
        await pg.mouse.move(box['x'] + box['width'] * 0.7, box['y'] + 40); await pg.wait_for_timeout(200)
        check('waterfall hover explains a step', await pg.evaluate("!!document.querySelector('.cht-tip') && getComputedStyle(document.querySelector('.cht-tip')).display === 'block'"))
        await pg.mouse.move(5, 5)
        # command palette
        await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(150)
        check('command palette opens with Ctrl+K', await pg.is_visible('#pal'))
        await pg.keyboard.type('methodology'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
        check('palette command navigates', await pg.evaluate("location.hash") == '#method')
        # experiments: reproduce
        await go(pg, 'experiments')
        rows = await pg.eval_on_selector_all('#ledger tbody tr', 'e => e.length')
        check('ledger records experiments', rows >= 8, rows)
        await pg.click('#ledger [data-load="0"]')
        await pg.wait_for_function("/reproduced|did not/.test(document.getElementById('expmsg').textContent)", timeout=60000)
        check('experiment reproduces exactly', 'reproduced exactly' in await pg.text_content('#expmsg'), await pg.text_content('#expmsg'))
        # report
        await go(pg, 'report')
        body = await pg.text_content('#rpbody')
        check('report has 22 sections', all(f'{i}. ' in body for i in range(1, 23)))
        check('report separates raw / adjusted / out-of-sample', all(s in body for s in ['Raw result', 'Statistically adjusted', 'Out of sample']))
        check('report embeds charts', await pg.eval_on_selector_all('#rpbody svg', 'e => e.length') >= 5)
        await pg.click('[data-dl="html"]'); await pg.wait_for_timeout(500)
        check('report export responds', len(await pg.text_content('#dlmsg')) > 0, await pg.text_content('#dlmsg'))
        # themes
        for theme in ['dark', 'light']:
            await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'"); await go(pg, 'dashboard', 500)
            await pg.screenshot(path=f'/tmp/e2e3-{theme}.png')
        await pg.evaluate("delete document.documentElement.dataset.theme")
        # widths
        widest = {}
        for w in [320, 375, 390, 430, 768, 1024]:
            ph = await b.new_page(viewport={'width': w, 'height': 860})
            ph.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            ph.on('pageerror', lambda e: errors.append(str(e)))
            await ph.goto(BASE); await wait_run(ph)
            mx = 0
            for v in VIEWS:
                await go(ph, v, 700 if v == 'fool' else 250)
                mx = max(mx, await ph.evaluate('document.documentElement.scrollWidth'))
                if w in (320, 390): await ph.screenshot(path=f'/tmp/e2e3-{w}-{v}.png', full_page=False)
            widest[w] = mx
            await ph.close()
        check('no horizontal scrolling at 320–1024 px', all(widest[w] <= w + 1 for w in widest), widest)
        await b.close()
    check('no console errors', not errors, '; '.join(errors[:5]))
    failed = [k for k, v in results.items() if not v]
    print(f'\n{len(results) - len(failed)}/{len(results)} browser checks passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
