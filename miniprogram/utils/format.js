// 日期和金额的显示格式。档案日期用 2026.11.28 这种写法，和展签一致。
const pad = (n) => String(n).padStart(2, "0");
const at = (ts) => new Date(ts || Date.now());

function date(ts) {
  const t = at(ts);
  return `${t.getFullYear()}.${pad(t.getMonth() + 1)}.${pad(t.getDate())}`;
}

function time(ts) {
  const t = at(ts);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

function dateTime(ts) {
  return `${date(ts)} ${time(ts)}`;
}

/** 分 → 元，整数元不带小数：16800 → "168"，16850 → "168.5"，16855 → "168.55" */
function yuan(fen) {
  const n = Math.round(Number(fen) || 0);
  const whole = Math.floor(n / 100);
  const rest = n % 100;
  if (!rest) return String(whole);
  return `${whole}.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}

module.exports = { date, time, dateTime, yuan, pad };
