import { useState } from 'react';
import { runAlgorithmExperiment } from '../api/client';

const fields = [
  ['discharges', 'Выполнено выдач', 0],
  ['ownLate', 'Просрочки по собственному плану', 0],
  ['ownDelayMin', 'Задержка по собственному плану, мин', 1],
  ['commonLate', 'Просрочки по исходной сетке', 0],
  ['commonDelayMin', 'Задержка по исходной сетке, мин', 1],
  ['machineIdleMin', 'Простой машин, мин', 1],
  ['ovenWaitMin', 'Ожидание готовых печей, мин', 1],
  ['intervalStdMin', 'СКО интервалов, мин', 2],
  ['maxOverholdMin', 'Макс. передержка, мин', 1],
  ['violations', 'Нарушения H1/H4', 0],
];
const fmt = (v, digits = 0) => Number.isFinite(v) ? v.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
const names = { b1_fifo: 'B1 · FIFO', b2_idle: 'B2 · Догон долга', b3_smooth: 'B3 · Сглаживание' };

function Bars({ rows, field, title, digits }) {
  const max = Math.max(1, ...rows.map(r => Number.isFinite(r[field]) ? r[field] : 0));
  return <section className="rounded-xl border border-slate-200 p-4">
    <h3 className="font-semibold text-sm mb-3">{title}</h3>
    {rows.map((r, i) => <div key={r.code} className="mb-3 last:mb-0">
      <div className="flex justify-between text-xs mb-1"><span>{names[r.code]}</span><strong>{fmt(r[field], digits)}</strong></div>
      <div className="bg-slate-100 h-4 rounded overflow-hidden"><div className={`h-full ${['bg-slate-500','bg-blue-600','bg-teal-600'][i]}`} style={{ width: `${Number.isFinite(r[field]) ? Math.max(0, r[field]) / max * 100 : 0}%` }} /></div>
    </div>)}
  </section>;
}
function exportCsv(result) {
  const cell = v => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const header = ['Алгоритм','Seed','Печей','Серийность','Отказ, мин','Старт окна, мин','Окно, мин','Допуск, мин','Шаг сетки, мин', ...fields.map(f => f[1])];
  const lines = [header, ...result.rows.map(r => [r.code,result.seed,result.ovenCount,result.seriality,result.failureMin,result.fromMin,result.windowMin,result.toleranceMin,result.deltaMin,...fields.map(f => r[f[0]])])];
  const blob = new Blob(['\uFEFF', lines.map(row => row.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `evraz-algorithms-${result.failureMin}min.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function AlgorithmExperiment() {
  const [duration, setDuration] = useState(60);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true); setResult(null); setError('');
    try { setResult(await runAlgorithmExperiment(duration)); }
    catch (e) { setError(e.message || 'Не удалось выполнить эксперимент'); }
    finally { setBusy(false); }
  }
  const b1 = result?.rows.find(r => r.code === 'b1_fifo');
  const b2 = result?.rows.find(r => r.code === 'b2_idle');
  const b3 = result?.rows.find(r => r.code === 'b3_smooth');
  const reduction = b1?.intervalStdMin > 0 && Number.isFinite(b3?.intervalStdMin) ? (1 - b3.intervalStdMin / b1.intervalStdMin) * 100 : null;
  return <div className="text-slate-800">
    <h2 className="text-lg font-bold mb-2">Лабораторное сравнение B1 / B2 / B3</h2>
    <p className="text-xs text-slate-600 mb-4">Сравнение алгоритмов при одинаковых исходных условиях.</p>
    <div className="flex flex-wrap items-end gap-3 mb-4">
      <label className="text-xs font-semibold">Длительность отказа<select disabled={busy} value={duration} onChange={e => {setDuration(Number(e.target.value));setResult(null);setError('');}} className="block mt-1 border border-slate-300 rounded-md p-2 text-sm bg-white">{[30,60,120].map(v => <option key={v} value={v}>{v} мин</option>)}</select></label>
      <button disabled={busy} onClick={run} className="bg-blue-600 disabled:opacity-50 text-white rounded-md px-4 py-2 text-sm font-semibold">{busy ? 'Выполняется…' : 'Запустить эксперимент'}</button>
      {result && <button onClick={() => exportCsv(result)} className="border border-slate-300 rounded-md px-4 py-2 text-sm">Выгрузить CSV</button>}
    </div>
    {error && <div role="alert" className="bg-red-50 text-red-700 rounded p-3 text-sm">{error}</div>}
    {busy && <p role="status" className="text-sm text-slate-500">Расчёт трёх независимых прогонов…</p>}
    {result && <>
      <div className="text-xs text-slate-600 mb-3">Результат: отказ {result.failureMin} мин · допуск {result.toleranceMin} мин · шаг {fmt(result.deltaMin, 2)} мин · один детерминированный сценарий</div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
        <Bars rows={result.rows} field="intervalStdMin" title="Разброс интервалов (СКО), мин" digits={2}/>
        <Bars rows={result.rows} field="commonDelayMin" title="Суммарная задержка от исходной сетки, мин" digits={1}/>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-xs text-left">
        <thead><tr className="border-b border-slate-300"><th className="py-2">Показатель</th>{result.rows.map(r => <th key={r.code} className="px-2 py-2 text-right whitespace-nowrap">{names[r.code]}</th>)}</tr></thead>
        <tbody>{fields.map(([key,label,digits]) => <tr key={key} className="border-b border-slate-100"><td className="py-2 pr-2">{label}</td>{result.rows.map(r => <td key={r.code} className="px-2 text-right tabular-nums">{fmt(r[key],digits)}</td>)}</tr>)}</tbody>
      </table></div>
      <div className="mt-4 text-sm text-slate-600">
        <p>Сравнение проводится относительно единого исходного графика при одинаковых условиях моделирования.</p>
      </div>
    </>}
  </div>;
}