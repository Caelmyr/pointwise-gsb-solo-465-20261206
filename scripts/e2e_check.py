#!/usr/bin/env python3
# End-to-end desk verification driven through the real UI with Playwright.
# Start the desk first:  python3 -m http.server 8123   (from the repo root)
# Then:                  python3 scripts/e2e_check.py
# Override with BASE_URL, HANDOFF_DIR, CHROME_PATH, DOWNLOAD_DIR as needed.
# The bundled Pointwise Chromium needs the extracted avahi libs on
# LD_LIBRARY_PATH in this image; see USAGE.txt.
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = os.environ.get('BASE_URL', 'http://127.0.0.1:8123/index.html')
ART = os.environ.get('HANDOFF_DIR', str(ROOT / 'handoff'))
DL = os.environ.get('DOWNLOAD_DIR', '/tmp/e2e-downloads')
os.makedirs(DL, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/opt/pointwise-env/browsers/chromium-1255/chrome-linux64/chrome')
fails = []
console_errors = []

def check(name, cond, extra=''):
    print(('PASS' if cond else 'FAIL'), name, extra)
    if not cond:
        fails.append(name)

def click_fraction(page, selector, fx, fy):
    box = page.locator(selector).bounding_box()
    page.mouse.click(box['x'] + fx * box['width'], box['y'] + fy * box['height'])

def set_number(page, sel, value):
    page.fill(sel, str(value))
    page.locator(sel).evaluate("el => el.dispatchEvent(new Event('change', {bubbles:true}))")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1440, 'height': 1400})
    page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    page.on('pageerror', lambda e: console_errors.append('PAGEERROR: ' + str(e)))
    page.goto(URL, wait_until='networkidle')
    page.wait_for_function('() => !!window.TilePress')

    # --- comparison panel ---
    summary = page.inner_text('#cmp-summary')
    check('comparison summary states identical legacy + 16 diffs + 1120',
          all(s in summary for s in ['[100, 100, 84, 108]', '16', '1120', 'MP-408', 'TM-491']), summary[:160])
    click_fraction(page, '#cmp-diff', 3.5 / 8, 0.5 / 8)  # cell (3,0)
    trace = page.inner_text('#cmp-trace')
    check('diff click traces (3,0): Maple 110 vs Turned 0', 'MP-408: 110' in trace and 'TM-491: 0' in trace, trace[:220])
    page.screenshot(path='/tmp/e2e-01-compare.png', full_page=False)

    # --- both plates through the normal mount/capture/export entry ---
    page.click('#mount'); page.click('#capture')
    check('Maple mounted and captured', 'MP-408' in page.inner_text('#plate-id'))
    click_fraction(page, '#original', 3.5 / 8, 0.5 / 8)
    check('Maple pixel read at (3,0) = 110 with serial', 'MP-408 (3,0) = 110' in page.inner_text('#sample-reading'), page.inner_text('#sample-reading'))
    page.select_option('#stock', 'turned'); page.click('#mount'); page.click('#capture')
    check('Turned Maple mounted and captured from normal entry', 'TM-491' in page.inner_text('#plate-id'))
    click_fraction(page, '#original', 3.5 / 8, 0.5 / 8)
    check('Turned pixel read at (3,0) = 0', 'TM-491 (3,0) = 0' in page.inner_text('#sample-reading'), page.inner_text('#sample-reading'))
    page.select_option('#stock', 'maple'); page.click('#mount'); page.click('#capture')

    # --- copy A: left=0, Row proposal, adopt step by step, seal, Row read ---
    set_number(page, '#order-left', 0)
    page.select_option('#order-reader', 'row')
    page.wait_for_selector('#plan-panel .plan-ready', timeout=5000)
    plan_txt = page.inner_text('#plan-panel')
    check('plan A suggests split 0 first', 'Adopt next cut: split 0' in plan_txt, plan_txt[:300])
    page.click('#plan-panel button[data-adopt="next"]')
    page.wait_for_function("document.querySelector('#plan-panel button[data-adopt=next]')?.textContent.includes('split 00')")
    page.click('#plan-panel button[data-adopt="next"]')
    page.wait_for_function("!document.querySelector('#plan-panel button[data-adopt=next]')")
    quality = page.inner_text('#quality')
    check('after adopting 0 then 00: Left 0 / Leaves 10', 'Left 0 / 120' in quality and 'Leaves 10 / 10' in quality, quality)
    page.click('#seal')
    page.wait_for_function("document.getElementById('seal-id').textContent.includes('Seal ')")
    seal_id = page.inner_text('#seal-id')
    check('copy A sealed with pixel leaves', '000.001.002.003' in seal_id, seal_id)
    sealed_plan = page.inner_text('#plan-panel')
    check('sealed plan A: RR-3 reads 64 cells peak 3', 'RR-3' in sealed_plan and '64 cells' in sealed_plan and 'peak 3/3' in sealed_plan, sealed_plan[:260])
    page.select_option('#rig-reader', 'row'); page.click('#rig-fit')
    page.click('#rig-probe'); page.click('#rig-probe')
    page.click('#rig-finish')
    page.wait_for_function("document.getElementById('rig-verdict').textContent === 'Accepted'")
    check('rig Row copy A: 64/64 peak 3 accepted',
          page.inner_text('#rig-progress') == '64 / 64' and page.inner_text('#rig-peak') == '3 / 3',
          page.inner_text('#rig-progress') + ' ' + page.inner_text('#rig-peak'))
    check('rig ledger has 64 rows', page.locator('#rig-ledger tr').count() == 64)
    page.click('#rig-issue')
    page.wait_for_selector('#rig-receipts .receipt', timeout=5000)
    with page.expect_download() as di:
        page.locator('#rig-receipts button').first.click()
    dl = di.value
    dl.save_as(f'{DL}/copyA-row-rig.csv')
    check('rig receipt CSV downloads', dl.suggested_filename.endswith('-rig.csv'), dl.suggested_filename)
    copy_a_csv = open(f'{DL}/copyA-row-rig.csv').read()
    check('copy A Row CSV is accept with 65 lines and X+|Y+',
          len(copy_a_csv.strip().split('\n')) == 65 and 'RR-3,X+|Y+,accept' in copy_a_csv)
    page.screenshot(path='/tmp/e2e-02-copyA-row-accept.png')

    # --- open the common four-leaf artifact as copy B ---
    page.locator('#open').set_input_files(f'{ART}/01-maple-four-leaves.desk.json')
    page.wait_for_function("document.getElementById('notice').textContent.includes('restored')")
    check('common four-leaf file reopened with 4 leaves', 'Leaves 4 / 10' in page.inner_text('#quality'), page.inner_text('#quality'))
    set_number(page, '#order-right', 0)
    page.select_option('#order-reader', 'column')
    page.wait_for_selector('#plan-panel .plan-ready')
    check('plan B suggests split 0 for Column', 'Adopt next cut: split 0' in page.inner_text('#plan-panel'))
    page.click('#plan-panel button[data-adopt="all"]')
    page.wait_for_function("document.getElementById('quality').textContent.includes('Right 0 / 960')")
    quality = page.inner_text('#quality')
    check('plan B adopted all: Left 120 Right 0 Leaves 10', 'Left 120 / 120' in quality and 'Right 0 / 960' in quality and 'Leaves 10 / 10' in quality, quality)
    page.click('#seal')
    page.wait_for_function("document.getElementById('seal-id').textContent.includes('Seal ')")
    check('copy B sealed fixed right-zero cut', '00.01.02.03.10.11.12.13.2.3' in page.inner_text('#seal-id'), page.inner_text('#seal-id'))
    page.wait_for_function("document.querySelector('#plan-panel .plan-ready') && document.getElementById('plan-panel').textContent.includes('CR-3')")
    check('sealed plan B evaluated for Column: complete', '64 cells' in page.inner_text('#plan-panel') and 'peak 3/3' in page.inner_text('#plan-panel'), page.inner_text('#plan-panel')[:200])
    # switch only the proposal machine to Row -> same seal shows the slot block
    page.select_option('#order-reader', 'row')
    page.wait_for_selector('#plan-panel .plan-blocked')
    bp = page.inner_text('#plan-panel')
    check('same fixed seal on Row in planner: block (6,0) need 11 busy 00/01/10',
          '(6,0)' in bp and 'leaf 11' in bp and '00, 01, 10' in bp, bp[:400])

    # --- real rig: Row blocks, Column accepts the SAME seal, Covered pending ---
    page.select_option('#rig-reader', 'row'); page.click('#rig-fit')
    page.click('#rig-probe'); page.click('#rig-probe')
    for _ in range(10):
        disabled = page.evaluate("() => document.getElementById('rig-step').disabled")
        if disabled:
            break
        page.click('#rig-step')
    page.wait_for_function("document.getElementById('rig-step').disabled === true")
    check('Row rig stopped with block and step disabled', 'stopped BEFORE cell (6,0)' in page.inner_text('#rig-reading') and page.evaluate("()=>document.getElementById('rig-step').disabled"),
          page.inner_text('#rig-reading')[:220])
    page.click('#rig-issue')
    page.wait_for_function("document.getElementById('rig-verdict').textContent.includes('Blocked')")
    check('Row return receipt issued (reject)', 'reject' in page.inner_text('#rig-receipts').lower())
    page.screenshot(path='/tmp/e2e-03-row-block.png')

    page.select_option('#rig-reader', 'column'); page.click('#rig-fit')
    page.click('#rig-probe'); page.click('#rig-probe')
    page.click('#rig-finish')
    page.wait_for_function("document.getElementById('rig-verdict').textContent === 'Accepted'")
    check('Column rig reads same seal 64/64 peak 3', page.inner_text('#rig-progress') == '64 / 64' and page.inner_text('#rig-peak') == '3 / 3')
    page.click('#rig-issue')
    page.wait_for_function("document.querySelectorAll('#rig-receipts .receipt').length === 2")
    receipts = page.locator('#rig-receipts .receipt').count()
    check('two rig receipts now kept (row return + column accept)', receipts == 2, f'count={receipts}')
    with page.expect_download() as di:
        page.locator('#rig-receipts button').nth(1).click()  # column receipt is the latest
    dl = di.value; dl.save_as(f'{DL}/fixed-column-rig.csv')
    col_csv = open(f'{DL}/fixed-column-rig.csv').read()
    check('column receipt CSV has 65 lines and CR-3 axes', len(col_csv.strip().split('\n')) == 65 and 'CR-3,Y+|X+,accept' in col_csv)

    page.select_option('#rig-reader', 'covered'); page.click('#rig-fit')
    page.click('#rig-probe')
    check('covered: first mark Y+ shown, second unread', page.inner_text('#rig-axes') == 'Y+ / unread', page.inner_text('#rig-axes'))
    page.click('#rig-probe')
    check('covered: second mark covered -> pending, step disabled',
          page.inner_text('#rig-axes') == 'Y+ / covered' and page.locator('#rig-step').is_disabled()
          and page.inner_text('#rig-verdict') == 'Awaiting marks')

    # --- phone-style resume from the saved mid-read artifact ---
    page.locator('#open').set_input_files(f'{ART}/08-phone-column-mid.desk.json')
    page.wait_for_function("document.getElementById('notice').textContent.includes('restored')")
    check('mid-read file resumes at 20/64 with live leaves',
          page.inner_text('#rig-progress') == '20 / 64' and '2' in page.inner_text('#rig-reading'),
          page.inner_text('#rig-progress') + ' | ' + page.inner_text('#rig-reading')[:160])
    page.click('#rig-finish')
    page.wait_for_function("document.getElementById('rig-verdict').textContent === 'Accepted'")
    check('resumed mid read finishes 64/64 without skipping', page.inner_text('#rig-progress') == '64 / 64' and page.locator('#rig-ledger tr').count() == 64)
    page.click('#rig-issue')
    with page.expect_download() as di:
        page.click('#rig-save')
    dl = di.value
    check('save intake point downloads the event desk json', dl.suggested_filename.endswith('-rig-point.json'), dl.suggested_filename)

    # --- one-split resume file drives advice from current leaf 00 ---
    page.locator('#open').set_input_files(f'{ART}/10-maple-one-split-resume.desk.json')
    page.wait_for_function("document.getElementById('notice').textContent.includes('restored')")
    page.wait_for_selector('#plan-panel button[data-adopt="next"]')
    btn = page.locator('#plan-panel button[data-adopt="next"]').inner_text()
    check('one-split file advice is split 00', 'split 00' in btn, btn)
    page.click('#plan-panel button[data-adopt="next"]')
    page.wait_for_function("!document.querySelector('#plan-panel button[data-adopt=next]')")
    page.click('#seal')
    page.wait_for_function("document.getElementById('seal-id').textContent.includes('handoff-resume-one-000.001.002.003.01.02.03.1.2.3')")
    check('resumed one-split path seals the same left-zero leaf account', True, page.inner_text('#seal-id'))
    page.screenshot(path='/tmp/e2e-04-resume-sealed.png', full_page=True)

    # --- legacy intake section still works (regression) ---
    page.select_option('#reader', 'column'); page.click('#fit')
    page.click('#probe'); page.click('#probe'); page.click('#finish'); page.click('#issue')
    page.wait_for_selector('#receipts .receipt', timeout=5000)
    check('legacy intake still issues its receipt', page.locator('#receipts .receipt').count() >= 1)

    # --- comparison CSV + diff PNG downloads ---
    with page.expect_download() as di:
        page.click('#cmp-csv')
    check('comparison CSV downloads', di.value.suggested_filename == 'two-plates-comparison.csv')
    with page.expect_download() as di:
        page.click('#cmp-png')
    check('difference PNG downloads', di.value.suggested_filename == 'MP-408-vs-TM-491-difference.png')

    page.screenshot(path='/tmp/e2e-05-final.png', full_page=True)
    browser.close()

print('\nCONSOLE/PAGE ERRORS:', [e for e in console_errors if 'favicon' not in e])
print('\nRESULT:', 'ALL E2E CHECKS PASSED' if not fails and not [e for e in console_errors if 'PAGEERROR' in e] else f'FAILURES={fails}')
sys.exit(1 if fails or any('PAGEERROR' in e for e in console_errors) else 0)
