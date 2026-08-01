// stronger -> weaker, all-in equity vs a random hand
export const HAND_RANKING = ['AA','KK','QQ','JJ','TT','99','88','AKs','AQs','77','AJs','AKo','ATs','66','AQo','AJo','KQs','A8s','ATo','A9s','KJs','KTs','KQo','A7s','55','A9o','A6s','QJs','KJo','KTo','A8o','A5s','K9s','A7o','A4s','K8s','A6o','A5o','44','A3s','QJo','K7s','QTs','A2s','Q9s','K9o','A4o','JTs','K8o','QTo','Q8s','K6s','A3o','A2o','K5s','K7o','J9s','K4s','Q9o','Q7s','JTo','K6o','Q8o','Q6s','J8s','K5o','K4o','K3s','J9o','T8s','33','Q7o','T9s','K2s','Q4s','Q5s','J7s','J6s','J8o','K3o','Q6o','22','Q2s','Q4o','T7s','Q3s','Q5o','J7o','K2o','T8o','T9o','J4s','98s','J5s','J6o','97s','T6s','Q3o','87s','J2s','Q2o','T7o','J3s','J4o','T5s','76s','T4s','86s','96s','J5o','98o','97o','T6o','J2o','87o','T2s','95s','J3o','65s','T5o','T3s','85s','94s','86o','96o','T4o','75s','76o','54s','84s','64s','92s','93s','T3o','74s','T2o','85o','95o','65o','83s','82s','75o','94o','63s','73s','84o','62s','54o','53s','52s','92o','93o','43s','64o','74o','72s','82o','42s','83o','73o','53o','63o','32s','52o','62o','72o','43o','42o','32o'];

const comboCount = cls => (cls.length === 2 ? 6 : cls[2] === 's' ? 4 : 12);

const PERCENTILE = new Map();
{
  let acc = 0;
  for (const cls of HAND_RANKING) {
    acc += comboCount(cls);
    PERCENTILE.set(cls, acc / 1326); // fraction of all combos at or above this hand
  }
}

// 0 (nuts) .. 1 (trash): share of combos ranked at-or-above this class.
export const percentileOf = cls => PERCENTILE.get(cls) ?? 1;

// Set of classes making up roughly the top `pct` (0..1) of all combos.
export function topRange(pct) {
  const out = new Set();
  for (const cls of HAND_RANKING) {
    if (percentileOf(cls) - comboCount(cls) / 1326 >= pct) break;
    out.add(cls);
  }
  return out;
}
