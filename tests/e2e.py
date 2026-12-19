"""
Browser tests for Overfit Lab v4.1 (headless Chrome via Playwright).

Usage:  python3 -m http.server 8766 &   then   python3 tests/e2e.py [base_url]

Covers: first run and dashboard, every section, themes (switch + persistence),
command palette, settings / reduced motion, RUNNING / COMPLETED / FAILED /
CANCELLED states, red team, alternate universes, null research process,
families, portfolio, landscape views + zoom, lockbox discipline, protocol
freeze + deviations, search declaration, auditor mode, reproducibility,
exports + record verification (and tampering), CSV upload + validation,
keyboard navigation, chart interaction, responsive layouts without horizontal
overflow, and zero console errors. v4.1: evidence matrix, verdict confidence,
search ledger (declarations, coverage), execution model and capacity, PBO
purge/embargo controls, research lineage + replay, model risk, portable
research archive (export, verify, tamper, missing file), new strategy families.
"""
import asyncio, json, os, sys, tempfile
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8766/index.html'
VIEWS = ['dashboard', 'replay', 'selection', 'pbo', 'chance', 'landscape', 'redteam', 'families', 'portfolio', 'regimes', 'costs', 'metrics',
         'lockbox', 'dof', 'protocol', 'provenance', 'audit', 'lineage', 'modelrisk', 'setup', 'fool', 'experiments', 'report', 'method']
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail and not ok else ''))


async def runs(pg):
    return await pg.evaluate("+document.body.dataset.runs || 0")


async def wait_runs(pg, n, timeout=180000):
    await pg.wait_for_function(f"(+document.body.dataset.runs||0) >= {n}", timeout=timeout)


async def go(pg, v):
    await pg.evaluate(f"location.hash = '#{v}'")
    await pg.wait_for_function(f"!document.getElementById('v-{v}')?.hidden", timeout=10000)
    await pg.wait_for_timeout(250)


async def text(pg, sel):
    return await pg.evaluate(f"(document.querySelector({json.dumps(sel)})||{{}}).textContent||''")


async def canvas_ink(pg, cid):
    """Share of non-background pixels on a canvas (proves something was drawn)."""
    return await pg.evaluate("""(id) => { const c = document.getElementById(id); if (!c || !c.width) return 0;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n++; return n / (d.length / 16); }""", cid)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        pg = await ctx.new_page()
        errors = []
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(BASE)
        await wait_runs(pg, 1)
        await pg.wait_for_function("document.getElementById('runner').hidden", timeout=10000)
        check('run screen gets out of the way after completion', True)

        # ------------------------------------------------------------ first run & dashboard
        st = await pg.get_attribute('#status', 'data-s')
        check('first experiment runs automatically and completes', st == 'COMPLETED', st)
        check('verdict pill shows one of the three fundamental states', (await text(pg, '#vpill')) in ('EVIDENCE OF SKILL', 'INSUFFICIENT EVIDENCE', 'EVIDENCE AGAINST'), await text(pg, '#vpill'))
        check('experiment ID shown in the header', (await text(pg, '#expid')).startswith('OL-'))
        t = await text(pg, '#v-dashboard')
        check('dashboard answers the three questions', all(q in t for q in ['What did I find?', 'How much did I search?', 'How much should I trust it?']))
        check('six credibility scores', await pg.locator('#v-dashboard .meter').count() == 6)
        check('research pipeline has ten stages', await pg.locator('#v-dashboard .pipe button').count() == 10)
        await pg.locator('#v-dashboard .pipe button').nth(4).click()
        await pg.wait_for_timeout(200)
        check('pipeline stage opens its details', await pg.locator('#v-dashboard .pdet').count() == 1 and 'Fails if' in await text(pg, '#v-dashboard .pdet'))
        check('credibility map drawn', await canvas_ink(pg, 'dCred') > 0.05)
        check('waterfall drawn', await canvas_ink(pg, 'dWf') > 0.02)
        check('"What would strengthen this research?" lists numbered, computed requirements', await pg.locator('#v-dashboard ol.convince li').count() >= 3 and 'What would strengthen this research?' in t)
        check('evidence matrix rates nine categories', await pg.locator('#v-dashboard .matrix .mx').count() == 9 and all(s in t for s in ['Data integrity', 'Cost robustness', 'Lockbox integrity', 'Statistical agreement']))
        check('scores carry the diagnostic-score disclaimer', 'Diagnostic score — not a probability and not a statistical quantity.' in t)
        check('verdict shows its confidence level', 'CONFIDENCE' in t)
        await pg.locator('#dWf').scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
        box = await pg.locator('#dWf').bounding_box()
        await pg.locator('#dWf').hover(position={'x': box['width'] * 0.7, 'y': 32}); await pg.wait_for_timeout(200)
        tip = await pg.evaluate("[document.querySelector('.cht-tip')?.style.display, document.querySelector('.cht-tip')?.textContent || '']")
        check('waterfall hover explains the step', tip[0] == 'block' and len(tip[1]) > 20, str(tip))
        # brush zoom + reset on the equity chart
        await pg.locator('#dEq').scroll_into_view_if_needed()
        eb = await pg.locator('#dEq').bounding_box()
        await pg.mouse.move(eb['x'] + 120, eb['y'] + 100); await pg.mouse.down(); await pg.mouse.move(eb['x'] + 300, eb['y'] + 100, steps=6); await pg.mouse.up()
        zoomed = await pg.evaluate("!!document.getElementById('dEq')._range")
        await pg.mouse.dblclick(eb['x'] + 200, eb['y'] + 100)
        check('line chart brush-zooms and double-click resets', zoomed and not await pg.evaluate("!!document.getElementById('dEq')._range"))

        # ------------------------------------------------------------ every section renders
        broken = []
        for v in VIEWS:
            await go(pg, v)
            t = await text(pg, f'#v-{v}')
            if 'could not be drawn' in t or await pg.locator(f'#v-{v} .vhead h1').count() != 1:
                broken.append(v)
        check('all 24 sections render with a title and no error', not broken, str(broken))
        await go(pg, 'selection')
        check('reading guide on every analysis section', await pg.locator('#v-selection .guide').count() == 1 and 'What can invalidate it?' in await text(pg, '#v-selection .guide'))
        check('multiple testing shows all methods incl. step-down', 'Step-down bootstrap' in await text(pg, '#v-selection') and 'DSR audit' in await text(pg, '#v-selection'))
        await go(pg, 'pbo')
        t = await text(pg, '#v-pbo')
        check('PBO compares four designs', all(s in t for s in ['Standard CSCV', 'Purged', 'Embargoed', 'Purged + embargoed']))
        check('PBO carries the selection-instability warning', 'PBO measures selection instability under the chosen validation procedure. It does not directly prove whether an economic edge exists.' in t)
        await pg.fill('#pbPurge', '3'); await pg.fill('#pbEmb', '2')
        n0 = await runs(pg); await pg.click('#pbApply'); await wait_runs(pg, n0 + 1); await go(pg, 'pbo')
        check('purge and embargo are configurable and re-run the experiment', 'Current: purge 3, embargo 2' in await text(pg, '#v-pbo'))
        await go(pg, 'costs')
        t = await text(pg, '#v-costs')
        check('break-even evidence levels by cost', await pg.locator('#v-costs .evstrip .ev').count() >= 10 and 'STRONG DSR ≥ 95%' in t)
        check('capacity curves drawn and labelled as a model-based estimate', await canvas_ink(pg, 'capS') > 0.01 and await canvas_ink(pg, 'capC') > 0.01 and 'Model-based estimate' in t)
        await pg.fill('#cm-capital', '1000000000'); await pg.fill('#cm-adv', '200000000'); await pg.fill('#cm-financingBps', '100')
        n0 = await runs(pg); await pg.click('#cmApply'); await wait_runs(pg, n0 + 1); await go(pg, 'costs')
        t = await text(pg, '#v-costs')
        check('execution model applies: dynamic regime with impact and financing', 'dynamic' in t and 'Financing, borrow, cash' in t and 'Capped trades' in t)
        await pg.click('#cmClear'); await wait_runs(pg, n0 + 2)

        # ------------------------------------------------------------ themes
        await pg.evaluate("OL.setTheme('graphite')")
        await pg.wait_for_timeout(200)
        g = await pg.get_attribute('html', 'data-theme')
        bg_g = await pg.evaluate("getComputedStyle(document.body).backgroundColor")
        await pg.evaluate("OL.setTheme('light')")
        bg_l = await pg.evaluate("getComputedStyle(document.body).backgroundColor")
        check('three themes switch instantly', g == 'graphite' and bg_g != bg_l)
        await pg.evaluate("OL.setTheme('dark')")
        await pg.reload(); await wait_runs(pg, 1)
        check('theme persists across reloads', await pg.get_attribute('html', 'data-theme') == 'dark')

        # ------------------------------------------------------------ command palette
        await pg.keyboard.press('Control+k')
        open1 = not await pg.locator('#pal').is_hidden()
        await pg.keyboard.type('theme graphite'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        check('Ctrl+K palette runs a command (change theme)', open1 and await pg.get_attribute('html', 'data-theme') == 'graphite')
        await pg.keyboard.press('Control+k'); await pg.keyboard.type('open pbo'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        check('palette navigates (Open PBO)', (await pg.evaluate("location.hash")) == '#pbo')
        await pg.keyboard.press('Control+k'); await pg.keyboard.press('Escape')
        check('Escape closes the palette', await pg.locator('#pal').is_hidden())
        await pg.evaluate("OL.setTheme('dark')")

        # ------------------------------------------------------------ settings & reduced motion
        await pg.click('#setBtn')
        check('settings dialog opens', await pg.evaluate("document.getElementById('settings').open"))
        await pg.click('#motionSeg button[data-motion=reduce]')
        check('reduced-motion option applies', await pg.get_attribute('html', 'data-motion') == 'reduce')
        await pg.click('#motionSeg button[data-motion=""]')
        await pg.click('#settings .df [data-close]')

        # ------------------------------------------------------------ red team (RUNNING -> COMPLETED)
        await go(pg, 'redteam')
        n0 = await runs(pg)
        await pg.click('#v-redteam .attack')
        await pg.wait_for_timeout(250)
        running = await pg.get_attribute('#status', 'data-s')
        runner_vis = not await pg.locator('#runner').is_hidden()
        stage_txt = await text(pg, '#runStages')
        await wait_runs(pg, n0 + 1)
        check('RUNNING state with live stage list while attacking', running == 'RUNNING' and runner_vis and 'red-team' in stage_txt, running)
        check('red team completes with a PASSED/WARNINGS/FAILED tally', 'PASSED' in await text(pg, '#v-redteam .tally') and await pg.locator('#v-redteam .atk').count() == 20)
        check('each attack shows method and rule', await pg.locator('#v-redteam .atk dl').count() == 20)

        # ------------------------------------------------------------ cancellation
        await go(pg, 'chance')
        await pg.fill('#cM', '3000')
        n0 = await runs(pg)
        await pg.click('#cRun')
        await pg.wait_for_timeout(700)
        was_running = await pg.get_attribute('#status', 'data-s') == 'RUNNING'
        await go(pg, 'method')
        responsive = was_running and await pg.locator('#v-method .vhead h1').count() == 1 and await pg.get_attribute('#status', 'data-s') == 'RUNNING'
        await pg.click('#runCancel')
        await wait_runs(pg, n0 + 1)
        check('CANCELLED state after cancelling a long run', await pg.get_attribute('#status', 'data-s') == 'CANCELLED' and 'CANCELLED' in await text(pg, '#runTitle'))
        check('UI stays responsive during a run (another section rendered while RUNNING)', responsive)

        # ------------------------------------------------------------ failed state
        n0 = await runs(pg)
        await pg.evaluate("OL.failTest()")
        await wait_runs(pg, n0 + 1)
        check('FAILED state is shown with the error', await pg.get_attribute('#status', 'data-s') == 'FAILED' and 'FAILED' in await text(pg, '#runTitle'))

        # ------------------------------------------------------------ null process & universes
        await go(pg, 'chance')
        await pg.fill('#cM', '40')
        n0 = await runs(pg); await pg.click('#cRun'); await wait_runs(pg, n0 + 1)
        t = await text(pg, '#v-chance')
        check('null research process: P50–P99, percentile, p-value, seed', all(s in t for s in ['P50', 'P99', 'Your percentile', 'Empirical p-value', 'Random seed']))
        n0 = await runs(pg); await pg.click('#uRun'); await wait_runs(pg, n0 + 1)
        t = await text(pg, '#v-chance')
        check('10,000 alternate universes with expected maximum', '10,000' in t and 'Expected maximum' in t and await canvas_ink(pg, 'cUni') > 0.02)

        # ------------------------------------------------------------ families & portfolio
        await go(pg, 'families')
        n0 = await runs(pg); await pg.click('#v-families [data-act=families]'); await wait_runs(pg, n0 + 1)
        t = await text(pg, '#v-families')
        check('family comparison with pooled (family-level) deflation', all(s in t for s in ['Moving-average crossover', 'Time-series momentum', 'Bollinger mean reversion', 'Volatility timing', 'DSR pooled']))
        await go(pg, 'portfolio')
        n0 = await runs(pg); await pg.click('#v-portfolio [data-act=portfolio]'); await wait_runs(pg, n0 + 1)
        check('portfolio: correlation matrix, clusters, combination search', await canvas_ink(pg, 'poCorr') > 0.1 and 'combinations' in await text(pg, '#v-portfolio'))

        # ------------------------------------------------------------ landscape
        await go(pg, 'landscape')
        modes_ok = True
        for m in ['contour', 'surface', 'slices', 'heat']:
            await pg.click(f'#lsV button[data-v={m}]'); await pg.wait_for_timeout(150)
            modes_ok = modes_ok and await canvas_ink(pg, 'lsC') > 0.02
        check('landscape heatmap / contour / 3D / slices all draw', modes_ok)
        lb = await pg.locator('#lsC').bounding_box()
        await pg.mouse.move(lb['x'] + lb['width'] / 2, lb['y'] + lb['height'] / 2)
        await pg.mouse.wheel(0, -300); await pg.wait_for_timeout(150)
        z = await pg.evaluate("!!document.getElementById('lsC')._view")
        await pg.mouse.dblclick(lb['x'] + lb['width'] / 2, lb['y'] + lb['height'] / 2)
        check('landscape zooms with the wheel and resets on double-click', z and not await pg.evaluate("!!document.getElementById('lsC')._view"))
        check('Parameter Stability Score explained', 'Stability Score' in await text(pg, '#v-landscape') and 'Moran' in await text(pg, '#v-landscape'))

        # ------------------------------------------------------------ protocol, declaration
        await go(pg, 'protocol')
        await pg.fill('#prHyp', 'Trend persists.'); await pg.fill('#prCrit', 'DSR >= 95% conservative')
        await pg.click('#prFreeze'); await pg.wait_for_timeout(300)
        t = await text(pg, '#v-protocol')
        check('freeze research protocol gives an ID and a hash', 'PR-' in t and 'SHA-256' in t)
        await go(pg, 'dof')
        t = await text(pg, '#v-dof')
        check('search ledger shows observed / declared / unknown coverage', all(s in t for s in ['OBSERVED', 'DECLARED EXTERNAL', 'UNKNOWN', 'Possible', 'Multiple-testing corrections only account for search that can be reconstructed or credibly disclosed.']))
        check('complexity score carries its bookkeeping statement', 'This is a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.' in t)
        await pg.select_option('#dlKey', 'lookbacks'); await pg.fill('#dlExtra', '4'); await pg.fill('#dlNote', 'lookbacks tried in a notebook'); await pg.click('#dlAdd'); await pg.wait_for_timeout(300)
        t = await text(pg, '#v-dof')
        check('search declaration turns UNKNOWN items into DECLARED, with note, time and label', 'DECLARED' in t and 'lookbacks tried in a notebook' in t and 'not verified' in t and 'Statistical correction only accounts for research choices that have been disclosed' in t)
        check('declared search shown as a DSR sensitivity only', 'DSR sensitivity' in t and 'observed search only' in t)
        await pg.click('#v-dof details.more summary'); await pg.fill('#dc-families', '3'); await pg.click('#dcSave'); await pg.wait_for_timeout(300)
        check('v4 totals are converted without double counting (OBSERVED + DECLARED)', 'OBSERVED + DECLARED' in await text(pg, '#v-dof'))

        # ------------------------------------------------------------ reproducibility & audit
        await go(pg, 'audit')
        n0 = await runs(pg); await pg.click('#auRepro'); await wait_runs(pg, n0 + 1); await pg.wait_for_timeout(300)
        check('exact re-run reproduces the digest', 'reproduced' in await text(pg, '#auReproOut'))
        t = await text(pg, '#v-audit')
        check('auditor checklist has nine checks and a final verdict', all(s in t for s in ['DATA INTEGRITY', 'LOOK-AHEAD', 'SELECTION LEAKAGE', 'LOCKBOX DISCIPLINE', 'SEARCH DISCLOSURE', 'OOS EVIDENCE', 'MULTIPLE TESTING', 'PARAMETER STABILITY', 'REPRODUCIBILITY']) and 'FINAL:' in t)

        # exports + record verification
        await go(pg, 'report')
        check('report has at least 22 numbered sections', await pg.evaluate("document.querySelectorAll('#v-report .olr h2').length") >= 22)
        async with pg.expect_download() as dl:
            await pg.click('#v-report [data-act=export-json]')
        d = await dl.value
        path = os.path.join(tempfile.gettempdir(), 'ol-record.json'); await d.save_as(path)
        rec = json.load(open(path))
        check('JSON export downloads a v4 record with an integrity hash', rec.get('schema') == 'overfit-lab/experiment@4' and len(rec.get('integrity', '')) == 64)
        async with pg.expect_download() as dl2:
            await pg.click('#v-report [data-act=export-html]')
        d2 = await dl2.value; hpath = os.path.join(tempfile.gettempdir(), 'ol-report.html'); await d2.save_as(hpath)
        check('HTML report downloads with the embedded record', 'id="experiment"' in open(hpath).read())
        # portable research archive: export, verify, tamper, missing file
        import zipfile
        async with pg.expect_download() as dla:
            await pg.click('#rpArchive')
        da = await dla.value; zpath = os.path.join(tempfile.gettempdir(), 'ol-archive.zip'); await da.save_as(zpath)
        names = zipfile.ZipFile(zpath).namelist()
        check('research archive ZIP holds the nine files', sorted(names) == sorted(['protocol.json', 'experiment.json', 'search-ledger.json', 'dataset-manifest.json', 'results.json', 'audit.json', 'calibration.json', 'report.html', 'hashes.json']), str(names))
        await go(pg, 'audit')
        a0 = await pg.evaluate("+document.body.dataset.archives || 0")
        await pg.set_input_files('#arFile', zpath); await pg.wait_for_function(f"(+document.body.dataset.archives||0) >= {a0 + 1}", timeout=120000); await pg.wait_for_timeout(300)
        t = await text(pg, '#v-audit')
        check('imported archive verifies, including a re-run of the results', 'INTEGRITY: VERIFIED' in t and 'reproduced the digest exactly' in t, t[-600:])
        def rezip(src, dst, edit=None, drop=None):
            zi = zipfile.ZipFile(src); zo = zipfile.ZipFile(dst, 'w', zipfile.ZIP_STORED)
            for n in zi.namelist():
                if n == drop: continue
                data = zi.read(n)
                if edit and n == edit[0]: data = edit[1](data)
                zo.writestr(n, data)
            zo.close()
        t1 = os.path.join(tempfile.gettempdir(), 'ol-archive-tampered.zip'); rezip(zpath, t1, edit=('results.json', lambda d: d.replace(b'"digest"', b'"x": 1, "digest"')))
        await pg.set_input_files('#arFile', t1); await pg.wait_for_function(f"(+document.body.dataset.archives||0) >= {a0 + 2}", timeout=60000); await pg.wait_for_timeout(300)
        t = await text(pg, '#v-audit')
        check('a modified archive file is detected and named', 'INTEGRITY: FAILED' in t and 'Modified since export: results.json' in t)
        t2 = os.path.join(tempfile.gettempdir(), 'ol-archive-missing.zip'); rezip(zpath, t2, drop='search-ledger.json')
        await pg.set_input_files('#arFile', t2); await pg.wait_for_function(f"(+document.body.dataset.archives||0) >= {a0 + 3}", timeout=60000); await pg.wait_for_timeout(300)
        check('a missing archive file is detected', 'INTEGRITY: FAILED' in await text(pg, '#v-audit') and 'Missing: search-ledger.json' in await text(pg, '#v-audit'))

        # research lineage & model risk
        await go(pg, 'lineage')
        check('research lineage has eleven chained stages', await pg.locator('#v-lineage .ln').count() == 11)
        await pg.click('#v-lineage .ln[data-k=correction]'); await pg.wait_for_timeout(200)
        t = await text(pg, '#v-lineage')
        check('lineage stage shows inputs, outputs, configuration, calculation and hashes', all(s in t for s in ['Inputs', 'Outputs', 'Configuration', 'Calculation', 'Parent hash', 'Stage hash', 'dsrExact']))
        n0 = await runs(pg); await pg.click('#linReplay'); await wait_runs(pg, n0 + 1); await pg.wait_for_timeout(300)
        check('lineage replay reproduces every stage hash', 'all 11 stage hashes reproduced' in await text(pg, '#v-lineage'))
        await go(pg, 'modelrisk')
        t = await text(pg, '#v-modelrisk')
        check('model risk lists eight assumptions and the non-guarantee statement', await pg.locator('#v-modelrisk tbody tr').count() == 8 and 'It cannot guarantee future profitability or eliminate model risk.' in t)

        await go(pg, 'audit')
        await pg.set_input_files('#auFile', path); await pg.wait_for_timeout(400)
        check('exported record verifies against its hash', 'matches its integrity hash' in await text(pg, '#v-audit'))
        rec['verdict']['label'] = 'Survives'
        tpath = os.path.join(tempfile.gettempdir(), 'ol-tampered.json'); json.dump(rec, open(tpath, 'w'))
        await pg.set_input_files('#auFile', tpath); await pg.wait_for_timeout(400)
        check('a tampered record is detected', 'does NOT match' in await text(pg, '#v-audit'))
        await go(pg, 'dashboard')
        async with pg.expect_download() as dl3:
            await pg.click('#v-dashboard [data-export=dCred]')
        check('charts export as PNG', (await dl3.value).suggested_filename.endswith('.png'))

        # ------------------------------------------------------------ lockbox discipline
        await go(pg, 'lockbox')
        t = await text(pg, '#v-lockbox')
        check('lockbox preview leaks no performance', 'SEALED' in t and 'Lockbox Sharpe' not in t and 'Hidden until opened' in t)
        n0 = await runs(pg)
        await pg.click('#v-lockbox [data-act=lockbox]'); await pg.wait_for_timeout(200)
        check('opening the lockbox requires confirmation', await pg.evaluate("document.getElementById('confirm').open"))
        await pg.click('#cfYes'); await wait_runs(pg, n0 + 1); await pg.wait_for_timeout(300)
        await go(pg, 'lockbox')
        t = await text(pg, '#v-lockbox')
        check('lockbox opens once and logs a hashed event', 'OPENED' in t and 'Lockbox Sharpe' in t and 'Integrity log' in t)
        # change the research after opening -> contamination
        await pg.evaluate("OL.cfg = { ...OL.cfg, gridN: 9 }")
        n0 = await runs(pg); await pg.evaluate("OL.runResearch()"); await wait_runs(pg, n0 + 1)
        await go(pg, 'audit')
        check('research after the lockbox was seen is flagged (audit FAIL)', 'Searched after the lockbox was seen' in await text(pg, '#v-lockbox') or 'FAIL' in await text(pg, '#v-audit'))
        await go(pg, 'protocol')
        check('protocol deviations are highlighted after changing the research', 'CHANGED' in (await text(pg, '#v-protocol')).upper())
        await go(pg, 'replay')
        t = await text(pg, '#v-replay')
        check('research replay records protocol, search, red team and lockbox events', all(s in t for s in ['Dataset loaded', 'Protocol frozen', 'Variants evaluated', 'Red team executed', 'Lockbox opened']))
        await pg.click('#rpPrev'); await pg.wait_for_timeout(100)
        check('replay steps through events', 'step' in await text(pg, '#rpPos'))

        # ------------------------------------------------------------ auditor mode
        await pg.click('#modeSeg button[data-mode=auditor]'); await pg.wait_for_timeout(300)
        await pg.evaluate("location.hash = '#setup'"); await pg.wait_for_timeout(400)
        check('auditor mode lands on the research lineage and hides researcher-only sections', await pg.get_attribute('body', 'data-mode') == 'auditor' and (await pg.evaluate("location.hash")) == '#lineage' and await pg.locator('#rail a[data-v=setup]').is_hidden())
        await pg.click('#modeSeg button[data-mode=researcher]')

        # ------------------------------------------------------------ uploads & validation
        await go(pg, 'setup')
        await pg.click('#srcSeg button[data-src=prices]'); await pg.wait_for_timeout(200)
        await pg.click('#sample'); await pg.wait_for_timeout(200)
        t = await text(pg, '#v-setup')
        check('setup offers the strategy library and refuses to fake fundamentals', all(s in t for s in ['Donchian breakout', 'Cross-sectional momentum', 'Volatility-scaled momentum', 'Fundamental strategies require external fundamental data']))
        n0 = await runs(pg); await pg.click('#v-setup [data-act=run]'); await wait_runs(pg, n0 + 1)
        await go(pg, 'provenance')
        t = await text(pg, '#v-provenance')
        check('uploaded prices analysed; provenance shows date range and hash', '→' in t and 'SHA-256' in t and 'sample-prices' in t)
        await go(pg, 'setup')
        await pg.fill('#paste', 'date,a\n2020-01-02,100\n2020-01-01,-5\n2020-01-01,101')
        n0 = await runs(pg); await pg.click('#v-setup [data-act=run]'); await wait_runs(pg, n0 + 1)
        check('invalid data is refused with validation messages', await pg.get_attribute('#status', 'data-s') == 'FAILED' and 'Data validation' in await text(pg, '#v-setup'))
        await pg.click('#srcSeg button[data-src=synthetic]'); await pg.wait_for_timeout(150)
        await pg.click('.presets button:nth-child(2)')
        await wait_runs(pg, n0 + 2)
        check('a real-edge preset reaches a verdict', await pg.get_attribute('#status', 'data-s') == 'COMPLETED')

        # ------------------------------------------------------------ determinism & UI-state independence
        d1 = await pg.evaluate("OL.st.R.record.digest")
        await pg.evaluate("OL.setTheme('light')"); await pg.evaluate("OL.setMode('auditor')"); await pg.evaluate("OL.setMode('researcher')")
        n0 = await runs(pg); await pg.evaluate("OL.runResearch()"); await wait_runs(pg, n0 + 1)
        check('same configuration reproduces the same digest regardless of theme or mode', d1 == await pg.evaluate("OL.st.R.record.digest"))

        # ------------------------------------------------------------ fool yourself
        await go(pg, 'fool')
        await pg.wait_for_function("document.querySelector('#foolOut .meter')", timeout=30000)
        before = await text(pg, '#foolOut')
        await pg.locator('#f-N').fill('800'); await pg.locator('#f-N').dispatch_event('input')
        await pg.wait_for_function(f"document.querySelector('#foolOut').textContent !== {json.dumps(before)}", timeout=30000)
        check('fool-yourself sliders update the simulation', True)

        # ------------------------------------------------------------ keyboard
        await pg.goto(BASE + '#dashboard'); await wait_runs(pg, 1)
        await pg.evaluate("document.activeElement && document.activeElement.blur(); document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex')")
        await pg.keyboard.press('Tab')
        focused = await pg.evaluate("document.activeElement.textContent")
        check('skip link is the first tab stop', 'Skip to content' in focused)
        await pg.focus('#rail a[data-v=pbo]'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        check('rail links work from the keyboard', (await pg.evaluate("location.hash")) == '#pbo')
        check('canvases have accessible labels', await pg.evaluate("[...document.querySelectorAll('canvas.ch')].every(c => c.getAttribute('role') === 'img' && c.getAttribute('aria-label'))"))

        # ------------------------------------------------------------ responsive
        overflow = {}
        for w in [320, 375, 390, 430, 768, 1024]:
            mp = await ctx.new_page(); await mp.set_viewport_size({'width': w, 'height': 820})
            await mp.goto(BASE); await wait_runs(mp, 1)
            for v in VIEWS:
                await mp.evaluate(f"location.hash = '#{v}'"); await mp.wait_for_timeout(220)
                sw = await mp.evaluate("document.documentElement.scrollWidth")
                if sw > w + 1: overflow.setdefault(w, []).append((v, sw))
            if w in (320, 390):
                for v in ['dashboard', 'redteam', 'landscape', 'audit']:
                    await mp.evaluate(f"location.hash = '#{v}'"); await mp.wait_for_timeout(300)
                    await mp.screenshot(path=f'/tmp/e2e4-{w}-{v}.png')
            if w == 390:
                await mp.click('#menuBtn'); await mp.wait_for_timeout(300)
                check('mobile navigation drawer opens', await mp.evaluate("document.body.classList.contains('nav-open')"))
            await mp.close()
        check('no horizontal overflow at 320–1024 px in any section', not overflow, str(overflow))
        check('no console errors', not errors, '; '.join(errors[:5]))
        await b.close()

    passed = sum(1 for r in results if r[1])
    print(f'\n{passed}/{len(results)} browser checks passed')
    sys.exit(0 if passed == len(results) else 1)

asyncio.run(main())
