// Only loaded into the disposable Simulator copy before boot.js.
// Exercise the actual page, including native events, without starting location services.
(() => {
  'use strict';
  const find = selector => document.querySelector(selector);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const action = name => '[data-act="' + name + '"]';
  const selected = tab => find('#mobile ' + action('tab:' + tab) + '[aria-pressed="true"]');
  const title = () => find('#info h1')?.textContent.trim();
  const steps = [];
  let failure, recorder, received;
  // Observe the normal foreground request without generating extra traffic.
  // Provider availability is diagnostic and separate from UI test results.
  window.addEventListener('squaw-lifts', event => {
    const data = event.detail || {};
    received = {
      forecastMatches: Object.keys(parseQueues(data.snowlist)).length
    };
  });
  window.addEventListener('error', e => {
    failure ||= e.message + ' at ' + e.filename?.split('/').pop() + ':' + e.lineno;
  });
  window.addEventListener('unhandledrejection', e => { failure ||= String(e.reason); });
  window.addEventListener('squaw-state', e => { recorder = e.detail; });

  async function until(label, check, limit = 12000) {
    const end = Date.now() + limit;
    while (Date.now() < end) {
      if (failure) throw new Error(failure);
      const result = check();
      if (result) return result;
      await delay(75);
    }
    throw new Error('Timed out waiting for ' + label);
  }

  async function click(selector) {
    const target = await until('a tappable ' + selector, () => {
      const button = find(selector);
      if (!button || button.disabled) return;
      button.scrollIntoView({ block: 'center', inline: 'nearest' });
      const box = button.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (hit && button.contains(hit)) return button;
    });
    target.click();
    await delay(100);
  }

  async function tab(name) {
    await click('#mobile ' + action('tab:' + name));
    await until(name + ' selected', () => selected(name));
  }

  async function run() {
    await until('Lifts on launch', () => selected('lifts') && title() === 'Lifts', 25000);
    if (!recorder) window.SquawNative.latest();
    await until('Swift recorder state', () => recorder?.status === 'idle');
    await until("KT Times branding", () => document.title === "KT Times" && find("header .brand")?.getAttribute("aria-label") === "KT Times home");
    await document.fonts.ready;
    const tour = name => '#welcome [data-tour="' + name + '"]';
    await until('first-launch lift guide', () => find(tour('next')) && find('#tourTitle').textContent.includes('lift'));
    await click(tour('next'));
    await until('map guide', () => find('#tourTitle').textContent.includes('Know before'));
    await click(tour('back'));
    await click(tour('next'));
    await click(tour('next'));
    await click(tour('record'));
    await until('recording setup', () => find('#pop[open] ' + action('start')));
    if (recorder.status !== 'idle' || !read('welcomed', false) || find('#welcome')) {
      throw new Error('Tour must finish without starting GPS');
    }
    await click('#pop ' + action('dismiss'));
    steps.push('First launch and optional recording setup');
    const size = element => parseFloat(getComputedStyle(element).fontSize);
    const current = find('.sideSwitch [aria-pressed=true]');
    const other = find('.sideSwitch [aria-pressed=false]');
    const header = find('header');
    const bar = find('.mountainBar');
    if (getComputedStyle(header).backgroundColor !== getComputedStyle(bar).backgroundColor ||
        Math.abs(header.getBoundingClientRect().bottom - bar.getBoundingClientRect().top) > 1 ||
        size(current) <= size(other) || other.getBoundingClientRect().right > bar.querySelector('.ib').getBoundingClientRect().left) {
      throw new Error('Check Lifts header continuity and mountain tab layout');
    }
    steps.push('Lifts and live Swift bridge');
    await click('#source');
    await until('Today and past traffic dates',()=>find('#pop[open] #pickDate')&&find('#pop '+action('live')));
    // The one sample entry is clearly labeled and opens the local My Day replay, never a fake board.
    if(!/not real data/i.test(find('#pop '+action('sampleDay'))?.textContent||'')||
       /sample|simulated/i.test([...find('#pop').querySelectorAll('button,label,p')].filter(e=>e.dataset.act!=='sampleDay'&&!e.closest('[data-act=sampleDay]')).map(e=>e.textContent).join(' ')))
      throw Error('The day picker must label its only sample entry as not real data');
    await click('#pop '+action('dismiss'));

    for (const section of ['upper', 'lower']) {
      const label = section + ' mountain';
      const selector = action('section:' + section);
      const expanded = () => find(selector)?.getAttribute('aria-expanded');
      const rows = () => find('#zone-' + section + ' [data-lift]')?.offsetHeight;
      await until(label, () => find(selector)?.textContent.toLowerCase().includes(label)
        && expanded() === 'true' && rows());
      await click(selector);
      await until(label + ' collapsed', () => expanded() === 'false' && !rows());
      await click(selector);
      await until(label + ' reopened', () => expanded() === 'true' && rows());
      steps.push(label + ' lift rows, collapse and reopen');
    }

    await click('#info ' + action('search'));
    await until('compact trail symbols', () => ['green','blue','black','double'].every(grade => {
      const symbol = find('#results .trailSymbol .grade.' + grade);
      return symbol && symbol.offsetWidth > 0 && symbol.offsetWidth <= 16;
    }));
    const fold = action('foldRuns:l-aerial-tram');
    await click(fold);
    await until('collapsed run group', () => find('#group-l-aerial-tram')?.hidden);
    await click(fold);
    await until('expanded run group', () => find('#group-l-aerial-tram .runJump')?.offsetHeight);
    await click('#pop ' + action('dismiss'));
    steps.push('Compact trail symbols and collapsible lift groups');

    await tab('map');
    await until('rendered map', () => find('#terrain')?.clientHeight > 200 && find('#scale span'));
    const before = find('#scale span').style.width;
    await click('#mapview ' + action('in'));
    await until('map zoom', () => find('#scale span').style.width !== before);
    steps.push('Map and zoom');

    await tab('day');
    await until('My day', () => title() === 'My day' && find(action('record')) && !find(action('native')));
    if (find(action('sampleTrack')) || find(action('sample')) || find(action('alertDemo'))) {
      throw new Error('Production UI exposed a demo control');
    }
    await click(action('auto'));
    await until('automatic start panel', () => find('#pop[open] ' + action('autoOn')));
    if (autoStart?.enabled !== false) throw new Error('Automatic start must be off until chosen');
    await click('#pop ' + action('dismiss'));
    steps.push('Automatic start is offered and off by default');
    const priorDay=state.day;
    await click(action('tryDay'));
    await until('sample replay',()=>title()==='Sample day'&&document.querySelectorAll('.lapRail button').length===14);
    await click('.lapRail '+action('run:1'));
    if(!state.track?.preview || find(action('export')) || find(action('myTraffic')) || find(action('deleteDay')))
      throw Error('Preview should be read-only');
    await tab('lifts');
    if(state.track || state.day!==priorDay || read('days',[]).length || Object.keys(read('passLog',{})).length)
      throw Error('Preview affected saved days or traffic');
    await tab('day');
    steps.push('My Day sample stays out of the date picker and saved days');
    await importTrack(SkiEngine.toGPX(samplePoints(mountain)));
    await until('seven imported runs', () => title() === 'My day' &&
      find('#info .stats.trip > div:nth-child(3) b')?.textContent.trim() === '7', 12000);
    await until('combined day overview', () => find(action('dayMode:all')+'[aria-pressed=true]') &&
      document.querySelectorAll('.lapRail button').length === 14);
    await click('.lapRail ' + action('run:0'));
    await until('first recorded ride', () => title() === 'Gold Coast Funitel' && find(action('play'))?.textContent.includes('Play ride'));
    await click('.lapRail ' + action('run:1'));
    await until('descent after first ride', () => title() === 'Run 1 of 7' && find(action('play'))?.textContent.includes('Play run'));
    await click('.lapRail ' + action('run:2'));
    await until('next recorded ride', () => title() === 'Siberia Express');
    await click(action('dayMode:lifts'));
    await until('only rides', () => document.querySelectorAll('.lapRail button').length === 7);
    await click('.topicons ' + action('layers'));
    await until('mountain trail layer', () => find('#layer-dayTrails')?.checked);
    await click('#pop .popbody ' + action('dismiss'));
    const slider = find('#position');
    slider.value = '315';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    await until('downhill playback in Lifts', () => find('#playingPart')?.textContent === 'Skiing');
    await click('.lapRail ' + action('run:1'));
    await until('same ride in lifts view', () => title() === 'Siberia Express');
    await click(action('dayMode:trails'));
    await click('.lapRail ' + action('run:0'));
    await until('first descent', () => title() === 'Run 1 of 7');
    await click('.lapRail ' + action('run:1'));
    await until('second descent', () => title() === 'Run 2 of 7');
    await click(action('dayMode:all'));
    await click('.lapRail ' + action('run:1'));
    await click(action('run:-1'));
    await until('back to overview', () => title() === 'My day');
    await click('#info ' + action('play'));
    await until('moving replay', () => Number(find('#position')?.value) > 0);
    steps.push('My day, seven imported runs and replay');

    await click(action('myTraffic:t-mountain-run'));
    const count = () => Number(find('.trafik .number b')?.textContent.replace(/\D/g, ''));
    await until('two Mountain Run passes', () => count() === 2);
    await click(action('hour:10'));
    await until('one Mountain Run pass at 10 AM', () => count() === 1);
    await click(action('stepHour:1'));
    await until('next hour', () => find(action('hour:11') + '.cur'));
    await click(action('stepHour:-1'));
    await until('previous hour', () => find(action('hour:10') + '.cur'));
    steps.push('Repeat laps and Tahoe entry hours');
    await tab('traffic');
    const daily = await until('recorded traffic', count);
    await click(action('hour:11'));
    await until('11 AM counts', () => find(action('hour:11') + '.cur') && count() > 0 && count() < daily);
    await click(action('hour:-1'));
    await until('all-day counts', () => find(action('hour:-1') + '.picked') && count() === daily);
    steps.push('Hourly and all-day skier traffic');

    await tab('lifts');
    await until('Lifts after navigation', () => title() === 'Lifts' && find('#info [data-lift]'));
    // Check layout using a temporary row detached from the live data sources.
    const host = document.createElement('div');
    host.className = 'liftHome';
    host.style.cssText = 'position:fixed;visibility:hidden;width:100%';
    host.innerHTML = '<div class="liftItem"><button class="liftRow"><span class="rowtext"><strong>KT-22</strong></span><span class="reading"><b class="bigwait">12</b></span></button></div>';
    document.body.append(host);
    const wait = find('.liftItem .bigwait');
    if (size(wait) < 1.7 * size(wait.closest('.liftItem').querySelector('.rowtext strong'))) {
      throw new Error('Lift wait lost its emphasis');
    }
    host.remove();
    if (TahoeHours.windowAt().active && !received) {
      // Allow the existing request to finish before writing diagnostics.
      const deadline = Date.now() + 15000;
      while (!received && Date.now() < deadline) await delay(100);
    }
    if (failure) throw new Error(failure);
    steps.push('Back to Lifts');
  }

  function report(error) {
    window.SquawNative.share('ui-smoke.json', JSON.stringify({
      ok: !error, providers: received, error: error?.message, steps, title: title(),
      viewport: [innerWidth, innerHeight], browser: navigator.userAgent,
      toast: find('#toast.show')?.textContent
    }));
  }
  run().then(() => report(), report);
})();
