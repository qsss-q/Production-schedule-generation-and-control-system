import { useEffect, useRef, useState } from 'react';
import {
  configure,
  generateSchedule,
  getActiveRun,
  getActiveSettings,
  getEquipment,
  getMachines,
  getOvens,
  machineDown,
  machineUp,
  importMachinesCsv,
  importOvensCsv,
  importStateFile,
  logOperatorAction,
  runExportCsvUrl,
  saveSettings,
  setOvenAvailability,
  stateExportUrl,
} from '../api/client';

// Алгоритмы планирования (docs/05 §5): B1 — эталон, B2/B3 — способы погасить долг.
const ALGORITHMS = [
  { code: 'b1_fifo', label: 'B1 FIFO · эталон' },
  { code: 'b2_idle', label: 'B2 · догон долга' },
  { code: 'b3_smooth', label: 'B3 · сглаживание' },
];
const SCHEMES = ['2-1', '5-2', '9-2'];
// Машины комплекта: машинный код для /api/v1/machines/{code}/* и подпись.
const MACHINE_CHIPS = [
  { code: 'КВ', type: 'PUSHER', label: 'КВ', title: 'Коксовыталкиватель' },
  { code: 'ДСМ', type: 'DOOR_MACHINE', label: 'ДСМ', title: 'Двересъёмная машина' },
  { code: 'ТВ', type: 'QUENCHING_CAR', label: 'ТВ', title: 'Тушильный вагон' },
  { code: 'УВ', type: 'LOADING_CAR', label: 'УВ', title: 'Углезагрузочный вагон' },
];

const CHIP_OK = 'border border-[#10B981]/30 bg-[#10B981]/10 text-[#059669] hover:bg-[#10B981]/20';
const CHIP_OFF = 'border border-red-200 bg-red-50 text-red-600 hover:bg-red-100';

export default function LeftPanel({ ovens = [] }) {
  const [step, setStep] = useState(15);
  const [algorithm, setAlgorithm] = useState('b1_fifo');
  const [scheme, setScheme] = useState('9-2');
  const [shiftText, setShiftText] = useState('Окно смены 08:00 – 20:00');
  const [idleText, setIdleText] = useState('Порог просрочки до срыва графика 30 мин');

  // данные из БД
  const [settings, setSettings] = useState(null);
  const [equipment, setEquipment] = useState([]);
  const [machineUnavailable, setMachineUnavailable] = useState({});
  const [dbError, setDbError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  // доступность печей по номерам: из живого API (unavailable) с локальной подсветкой
  const [unavailable, setUnavailable] = useState({});
  const fileRef = useRef(null);
  const fileKind = useRef(null);
  const stateFileRef = useRef(null);

  // Настройки и справочник оборудования берём из БД: GET /api/settings/active, GET /api/equipment
  useEffect(() => {
    let alive = true;
    getActiveSettings()
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        if (s.stepMinutes != null) setStep(s.stepMinutes);
        const mapped = { FIFO: 'b1_fifo', IDLE_OPTIMIZATION: 'b2_idle', SMOOTH: 'b3_smooth' }[s.algorithm];
        if (mapped) setAlgorithm(mapped);
        if (s.shiftStart && s.shiftEnd) {
          setShiftText(`Окно смены ${String(s.shiftStart).slice(0, 5)} – ${String(s.shiftEnd).slice(0, 5)}`);
        }
        if (s.maxIdleMinutes != null) setIdleText(`Порог просрочки до срыва графика ${s.maxIdleMinutes} мин`);
      })
      .catch((e) => alive && setDbError(e.message));
    getEquipment()
      .then((list) => alive && setEquipment(list))
      .catch((e) => alive && setDbError(e.message));
    getMachines()
      .then((list) => {
        if (!alive) return;
        setMachineUnavailable(Object.fromEntries(list.map((machine) => [machine.code, Boolean(machine.down)])));
      })
      .catch((e) => alive && setMessage(`Не удалось получить состояние машин: ${e.message}`));
    return () => { alive = false; };
  }, []);

  const ovenItem = (num) => equipment.find((e) => e.name === `Печь П-${num}`);
  // Сопоставляем машины по стабильному enum EquipmentType, а не по тексту
  // названия (названия могут меняться при импорте CSV).
  const machineItems = MACHINE_CHIPS;

  // Переключение машины выполняется через API симулятора и не зависит от наличия
  // строки в справочнике PostgreSQL. Коды КВ/ДСМ/ТВ/УВ — контракт /api/v1/machines.
  const toggleMachine = async (machine) => {
    const down = Boolean(machineUnavailable[machine.code]);
    try {
      setBusy(true);
      if (down) await machineUp(machine.code);
      else await machineDown(machine.code, 0);
      const list = await getMachines();
      setMachineUnavailable(Object.fromEntries(list.map((item) => [item.code, Boolean(item.down)])));
      setEquipment((items) => items.map((item) => item.type === machine.type
        ? { ...item, available: !down } : item));
      logOperatorAction(`${machine.title}: ${down ? 'возвращена в работу' : 'выведена из строя'}`)
        .catch(() => {});
    } catch (e) {
      setMessage(`Ошибка управления ${machine.label}: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };


  // Печь из живого прогона: вывод из серии / возврат — слот пропускается, порядок тот же
  const toggleOven = async (num) => {
    const next = !(unavailable[num] ?? false);
    try {
      await setOvenAvailability(num, !next, next ? 'выведена оператором' : 'возврат в серию');
      setUnavailable((prev) => ({ ...prev, [num]: next }));
      const item = ovenItem(num);
      if (item) setEquipment((list) => list.map((e) => (e.id === item.id ? { ...e, available: !next } : e)));
      logOperatorAction(`Печь П-${num}: ${next ? 'выведена из серии' : 'возвращена в серию'}`, 'OVEN_AVAILABILITY').catch(() => {});
    } catch (e) {
      setMessage(`Ошибка: ${e.message}`);
    }
  };

  // «Сформировать график»: сохраняем настройки в БД и запускаем прогон планировщика.
  // Алгоритм и шаг реально влияют на план; схема пересобирает батарею.
  const handleGenerate = async () => {
    setBusy(true);
    setMessage('');
    try {
      const win = shiftText.match(/(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})/);
      const idle = idleText.match(/(\d+)/);
      if (settings) {
        const next = {
          ...settings,
          stepMinutes: step,
          algorithm,
          shiftStart: win ? `${win[1].padStart(2, '0')}:${win[2]}` : settings.shiftStart,
          shiftEnd: win ? `${win[3].padStart(2, '0')}:${win[4]}` : settings.shiftEnd,
          maxIdleMinutes: idle ? Number(idle[1]) : settings.maxIdleMinutes,
          defaultPriority: 1, // единый приоритет для совместимости с API
        };
        const saved = await saveSettings(settings.id, next);
        if (saved.algorithm !== settings.algorithm) {
          await logOperatorAction(`Алгоритм планирования: ${settings.algorithm} → ${saved.algorithm}`);
        }
        if (saved.stepMinutes !== settings.stepMinutes) {
          await logOperatorAction(`Шаг между выдачами: ${settings.stepMinutes} → ${saved.stepMinutes} мин`);
        }
        setSettings(saved);
      }
      if (scheme !== undefined) {
        // серийность — параметр батареи: пересборка симулятора под выбранную схему
        await configure({ seriality: scheme });
      }
      const run = await generateSchedule();
      setMessage(`График сформирован: ${run.totalOperations} операций (${run.algorithmCode || algorithm}, схема ${scheme})`);
    } catch (e) {
      setMessage(`Ошибка: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  // Выбор файла: печи или машины (CSV), состояние батареи (JSON)
  const onFile = async ({ target }) => {
    const file = target.files?.[0];
    target.value = '';
    if (!file) return;
    setBusy(true);
    setMessage('');
    try {
      if (fileKind.current === 'state') {
        const state = await importStateFile(file);
        setMessage(`Состояние батареи загружено: ${state.simMinutes} мин симуляции, симуляция на паузе`);
        await logOperatorAction('Загружено состояние батареи из файла', 'SIMULATOR_IMPORT_STATE').catch(() => {});
        const [equipmentList, machinesList, ovensList] = await Promise.all([
          getEquipment(), getMachines(), getOvens(),
        ]);
        setEquipment(equipmentList);
        setMachineUnavailable(Object.fromEntries(machinesList.map((item) => [item.code, Boolean(item.down)])));
        setUnavailable(Object.fromEntries(ovensList.map((item) => [
          item.number, item.state === 'unavailable' || item.state === 'OUT_OF_SERIES',
        ])));
      } else {
        const result = fileKind.current === 'machines'
          ? await importMachinesCsv(file)
          : await importOvensCsv(file);
        setMessage(result.summary);
        const [list, machinesList, ovensList] = await Promise.all([
          getEquipment(), getMachines(), getOvens(),
        ]);
        setEquipment(list);
        setMachineUnavailable(Object.fromEntries(machinesList.map((item) => [item.code, Boolean(item.down)])));
        setUnavailable(Object.fromEntries(ovensList.map((item) => [
          item.number, item.state === 'unavailable' || item.state === 'OUT_OF_SERIES',
        ])));
      }
    } catch (e) {
      setMessage(`Ошибка: ${e.message}`);
    } finally {
      setBusy(false);
      fileKind.current = null;
    }
  };

  const pickFile = (kind) => {
    fileKind.current = kind;
    setImportDialogOpen(false);
    (kind === 'state' ? stateFileRef : fileRef).current?.click();
  };

  // Выгрузка результатов действующего прогона: план/факт/статусы в CSV (docs/04 §8)
  const exportResults = async () => {
    try {
      const run = await getActiveRun();
      if (!run?.id) {
        setMessage('Сначала сформируйте график — выгружать пока нечего');
        return;
      }
      window.open(runExportCsvUrl(run.id, 'operations'), '_blank');
    } catch (e) {
      setMessage(`Ошибка: ${e.message}`);
    }
  };

  const tableRows = [
    ...equipment.filter((e) => e.type !== 'OVEN'),
  ];

  return (
    // resize-x позволяет регулировать ширину панели мышкой
    <div className="w-[320px] min-w-[260px] max-w-[500px] resize-x overflow-y-auto overflow-x-hidden bg-white border-r border-slate-200 flex flex-col flex-shrink-0 z-10 shadow-[4px_0_15px_-3px_rgba(0,0,0,0.05)] h-full relative">
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
      <input ref={stateFileRef} type="file" accept=".json,application/json" className="hidden" onChange={onFile} />
      <div className="p-5 flex-1">
        <h2 className="text-lg font-bold mb-6 text-slate-800">Управление графиком выдачи</h2>
        {dbError && <div className="text-[11px] text-red-600 mb-3">Нет связи с БД: {dbError}</div>}

        <div className="mb-5">
          <label className="block text-[11px] text-slate-500 mb-1.5 font-medium">Алгоритм планирования</label>
          <select value={algorithm} onChange={(e) => setAlgorithm(e.target.value)}
            className="w-full border border-slate-300 rounded-md p-2 text-[13px] bg-white text-slate-700">
            {ALGORITHMS.map((a) => <option key={a.code} value={a.code}>{a.label}</option>)}
          </select>
        </div>

        <div className="mb-5">
          <label className="block text-[11px] text-slate-500 mb-1.5 font-medium">Схема серийности</label>
          <select value={scheme} onChange={(e) => setScheme(e.target.value)}
            className="w-full border border-slate-300 rounded-md p-2 text-[13px] bg-white text-slate-700">
            {SCHEMES.map((s) => <option key={s} value={s}>{s} {s === '9-2' ? '· базовая' : ''}</option>)}
          </select>
        </div>

        <div className="mb-5">
          <label className="block text-[11px] text-slate-500 mb-1.5 font-medium">Допустимый шаг между выдачами, мин</label>
          <div className="flex items-center gap-2">
            <button onClick={() => setStep(s => Math.max(0, s - 1))} className="w-8 h-8 border border-slate-300 rounded-md bg-white flex items-center justify-center hover:bg-slate-50 active:bg-slate-100 transition-colors text-slate-600 font-medium">-</button>
            <input type="text" value={step} readOnly className="w-16 h-8 text-center border border-slate-300 rounded-md text-[13px] focus:outline-none text-slate-700 font-medium" />
            <button onClick={() => setStep(s => s + 1)} className="w-8 h-8 border border-slate-300 rounded-md bg-white flex items-center justify-center hover:bg-slate-50 active:bg-slate-100 transition-colors text-slate-600 font-medium">+</button>
          </div>
        </div>

        <div className="mb-6 space-y-3">
          <input type="text" value={shiftText} onChange={(e) => setShiftText(e.target.value)} className="w-full border border-slate-300 rounded-md p-2 text-[13px] text-slate-700 bg-white hover:border-slate-400 transition-colors focus:outline-none" />
          <input type="text" value={idleText} onChange={(e) => setIdleText(e.target.value)} className="w-full border border-slate-300 rounded-md p-2 text-[13px] text-slate-700 bg-white hover:border-slate-400 transition-colors focus:outline-none" />
        </div>

        <div className="mb-6">
          <label className="block text-[11px] text-slate-500 mb-2 font-medium">Доступность · печи (клик — вывести из серии)</label>
          <div className="max-h-[92px] overflow-y-auto grid grid-cols-10 gap-1 mb-3 pr-1">
            {ovens.map((o) => {
              const off = unavailable[o.number] ?? o.state === 'unavailable';
              return (
                <button key={o.number} title={`П-${o.number}: ${off ? 'вне серии' : 'в серии'}`}
                  onClick={() => toggleOven(o.number)}
                  className={`${off ? CHIP_OFF : CHIP_OK} rounded text-[9px] py-1 font-semibold`}>
                  {o.number}
                </button>
              );
            })}
            {ovens.length === 0 && Array.from({ length: 69 }, (_, i) => (
              <span key={i} className="text-[9px] text-slate-300 text-center py-1">{i + 1}</span>
            ))}
          </div>
          <label className="block text-[11px] text-slate-500 mb-2 font-medium">Доступность · машины</label>
          <div className="grid grid-cols-4 gap-1.5">
            {machineItems.map((m) => {
              const down = Boolean(machineUnavailable[m.code]);
              return (
                <button key={m.code} type="button" title={`${m.title}: ${down ? 'выведена из строя' : 'в работе'}`}
                  disabled={busy} onClick={() => toggleMachine(m)}
                  className={`${down ? CHIP_OFF : CHIP_OK} rounded-md transition-colors text-[11px] py-2 font-semibold flex items-center justify-center gap-0.5 disabled:opacity-40 disabled:cursor-not-allowed`}>
                  {down ? '✕' : '✓'} {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5">
          <button onClick={handleGenerate} disabled={busy} className="w-full bg-[#2563EB] text-white rounded-md p-2.5 text-[13px] font-semibold shadow-sm hover:bg-blue-700 active:bg-blue-800 transition-colors disabled:opacity-60">{busy ? 'Формирую…' : 'Сформировать график'}</button>
          {message && <div className="text-[11px] text-slate-500">{message}</div>}
          <div className="flex gap-2.5">
            <button onClick={() => setImportDialogOpen(true)} disabled={busy}
              className="flex-1 border border-blue-200 bg-blue-50 text-blue-700 rounded-md p-2 text-[13px] font-semibold hover:bg-blue-100 transition-colors disabled:opacity-60">
              Импорт данных
            </button>
            <a href={stateExportUrl} title="Выгрузить состояние батареи в файл JSON"
              className="flex-1 border border-slate-200 bg-white rounded-md p-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50 transition-colors text-center">Экспорт состояния</a>
          </div>
          <button onClick={exportResults} className="w-full border border-slate-200 bg-white rounded-md p-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
            Выгрузка результатов (CSV)
          </button>
        </div>
      </div>

      <div className="bg-slate-50/80 p-5 border-t border-slate-200">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold text-[13px] text-slate-800">Справочник оборудования</h3>

        </div>
        <table className="w-full text-[11px] text-left">
          <thead className="text-slate-400 border-b border-slate-200">
            <tr><th className="font-medium pb-1.5">Объект</th><th className="font-medium pb-1.5">Тип</th><th className="font-medium pb-1.5 text-right">Доступ</th></tr>
          </thead>
          <tbody className="text-slate-600">
            {tableRows.map((e) => (
              <tr key={e.id} className="border-b border-slate-100 last:border-0">
                <td className={`py-1.5 font-medium ${e.available ? '' : 'text-slate-400'}`}>{e.name}</td>
                <td className={e.available ? '' : 'text-slate-400'}>{e.type === 'OVEN' ? 'Печь' : 'Механизм'}</td>
                <td className="text-right">
                  {e.available
                    ? <span className="text-[#059669] bg-[#10B981]/10 px-1.5 py-0.5 rounded font-semibold inline-block">доступен</span>
                    : <span className="text-red-600 bg-red-50 px-1.5 py-0.5 rounded font-semibold inline-block">недоступен</span>}
                </td>
              </tr>
            ))}
            {tableRows.length === 0 && (
              <tr><td colSpan={3} className="py-2 text-slate-400">Справочник пуст или нет связи с БД</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {importDialogOpen && (
        <div className="absolute inset-0 z-30 bg-slate-900/35 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="import-title"
            className="w-full max-w-[360px] rounded-xl bg-white shadow-xl border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 id="import-title" className="font-bold text-[15px] text-slate-800">Импорт данных</h3>
                <p className="text-[11px] text-slate-500 mt-1">Выберите тип загружаемого файла.</p>
              </div>
              <button type="button" onClick={() => setImportDialogOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Закрыть">×</button>
            </div>
            <div className="space-y-2">
              <button type="button" onClick={() => pickFile('ovens')}
                className="w-full text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <span className="block text-[13px] font-semibold text-slate-700">CSV — справочник печей</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">Импорт файла ovens.csv</span>
              </button>
              <button type="button" onClick={() => pickFile('machines')}
                className="w-full text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <span className="block text-[13px] font-semibold text-slate-700">CSV — справочник машин</span>
                <span className="block text-[11px] text-slate-500 mt-0.5">Импорт файла machines.csv</span>
              </button>
              <button type="button" onClick={() => pickFile('state')}
                className="w-full text-left rounded-lg border border-amber-200 bg-amber-50/60 p-3 hover:bg-amber-50">
                <span className="block text-[13px] font-semibold text-slate-700">JSON — состояние симулятора</span>
                <span className="block text-[11px] text-slate-600 mt-0.5">Заменит текущее состояние модели снимком из файла. После загрузки симуляция будет на паузе.</span>
              </button>
            </div>
            <button type="button" onClick={() => setImportDialogOpen(false)}
              className="w-full mt-3 rounded-md border border-slate-200 p-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
}
