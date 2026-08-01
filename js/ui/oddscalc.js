import { el } from './components.js';

const pct = x => (x * 100).toFixed(1).replace(/\.0$/, '') + '%';

// Compact glanceable cheat card: the call-price anchors + common outs.
export function quickRef() {
  const row = (a, b) => el('div.qr-row', {}, el('span', {}, a), el('span.num', {}, b));
  return el('div.quickref', {},
    el('div.qr-title', {}, '🧮 QUICK ODDS'),
    el('div.qr-sec', {}, 'Price to call'),
    row('⅓ pot bet', '20%'),
    row('½ pot bet', '25%'),
    row('⅔ pot bet', '28.6%'),
    row('Full pot bet', '33%'),
    el('div.qr-sec', {}, 'Outs'),
    row('Gutshot', '4'),
    row('Two overcards', '6'),
    row('Open-ender', '8'),
    row('Flush draw', '9'),
    row('FD + gutshot', '12'),
    row('FD + open-ender', '15'),
    el('div.qr-note', {}, 'Outs × 2 ≈ % per card. (× 4 only when all-in on the flop.) Call when your % beats the price.'));
}

// Interactive pot-odds calculator: plug in pot, bet and outs — the formulas
// recompute live with the numbers substituted, so the math becomes muscle memory.
export function potOddsCalculator(init = {}) {
  const state = {
    pot: init.pot ?? 12,
    bet: init.bet ?? 8,
    outs: init.outs ?? 9,
    mode: init.mode ?? '1', // '1' = one card to come, '2' = all-in on the flop
  };

  const outBox = el('div');

  const numInput = (key, label, min, max) => {
    const inp = el('input', {
      type: 'number', value: state[key], min, max, style: 'width:76px',
      oninput: e => { state[key] = Math.max(min, Math.min(max, +e.target.value || 0)); draw(); },
    });
    return el('label.opt', {}, `${label} `, inp);
  };
  const potIn = numInput('pot', 'Pot (bb)', 1, 500);
  const betIn = numInput('bet', 'Bet (bb)', 1, 500);
  const outsIn = numInput('outs', 'Outs', 0, 21);
  const modeSel = el('select', {
    onchange: e => { state.mode = e.target.value; draw(); },
  },
    el('option', { value: '1' }, 'One card to come (facing a turn bet)'),
    el('option', { value: '2' }, 'All-in on the flop (two cards)'));
  modeSel.value = state.mode;

  const setInput = (wrap, key, v) => {
    state[key] = v;
    wrap.querySelector('input').value = v;
    draw();
  };
  const betPreset = (label, f) => el('span.pill.size', {
    onclick: () => setInput(betIn, 'bet', Math.max(1, Math.round(state.pot * f))),
  }, label);
  const outsChip = (label, n) => el('span.pill.size', {
    onclick: () => setInput(outsIn, 'outs', n),
  }, `${label} (${n})`);

  function draw() {
    const { pot, bet, outs } = state;
    const need = bet / (pot + 2 * bet);
    const two = state.mode === '2';
    const rule = Math.min(0.95, (outs * (two ? 4 : 2)) / 100);
    const exact = two
      ? 1 - ((47 - outs) / 47) * ((46 - outs) / 46)
      : outs / 46;
    const margin = exact - need;
    const verdict = margin > 0.015 ? ['CALL — the price is right', 'ok']
      : margin < -0.015 ? ['FOLD — too expensive', 'bad']
      : ['COIN-FLIP — implied odds decide', 'meh'];

    outBox.replaceChildren(
      el('div.formula', { html:
        `<b>1 · The price.</b> You call <b>${bet}</b> to win what's out there (${pot} pot + ${bet} bet) plus your call:<br>` +
        `required equity = bet ÷ (pot + bet + call) = ${bet} ÷ (${pot} + ${bet} + ${bet}) = ${bet} ÷ ${pot + 2 * bet} = <b>${pct(need)}</b>` }),
      el('div.formula', { html:
        `<b>2 · Your draw.</b> Rule of ${two ? 4 : 2}: ${outs} outs × ${two ? 4 : 2}% ≈ <b>${pct(rule)}</b>` +
        ` &nbsp;<span class="muted">(exact: ${two
          ? `1 − (${47 - outs}/47 × ${46 - outs}/46) = <b>${pct(exact)}</b>`
          : `${outs} ÷ 46 unseen cards = <b>${pct(exact)}</b>`})</span>` }),
      el(`div.drill-feedback.${verdict[1]}`, { style: 'margin-top:4px' },
        el('b', {}, verdict[0]),
        ` — you hit ${pct(exact)} of the time and need ${pct(need)}.`,
        el('div.small.muted', { style: 'margin-top:4px' },
          margin > -0.06 && margin < 0.015
            ? 'Close calls tip to CALL with hidden draws and deep stacks (implied odds), and to FOLD with obvious draws that kill your action.'
            : 'Rule of 4 only applies when you see BOTH cards without paying again — i.e. all-in on the flop.')),
    );
  }

  draw();
  return el('div', {},
    el('div.row', { style: 'align-items:center' }, potIn, betIn, outsIn),
    el('div.row', { style: 'align-items:center;margin-top:6px' },
      el('span.small.muted', {}, 'Bet size:'),
      betPreset('⅓ pot', 1 / 3), betPreset('½ pot', 0.5), betPreset('⅔ pot', 2 / 3), betPreset('Pot', 1)),
    el('div.row', { style: 'align-items:center;margin-top:6px;gap:8px' },
      el('span.small.muted', {}, 'Common draws:'),
      outsChip('Gutshot', 4), outsChip('2 overcards', 6), outsChip('OESD', 8),
      outsChip('Flush draw', 9), outsChip('FD + gutshot', 12), outsChip('FD + OESD', 15)),
    el('label.opt', { style: 'margin-top:6px' }, 'Situation ', modeSel),
    el('div.spacer'),
    outBox,
    el('p.small.muted', { style: 'margin-top:8px' },
      'Anchors worth memorizing: ⅓ pot → 20% · ½ pot → 25% · ⅔ pot → 28.6% · full pot → 33%.'),
  );
}
