package ru.evraz.koks.sim.planner;

import ru.evraz.koks.sim.SimConfig;
import ru.evraz.koks.sim.Simulator;
import java.util.ArrayList;
import java.util.List;

/** Independent, repeatable laboratory experiment. Never references the live simulator or database. */
public final class AlgorithmExperiment {
    private AlgorithmExperiment() {}
    public record Row(String code, String name, int discharges, int ownLate,
                      double ownDelayMin, int commonLate, double commonDelayMin,
                      double machineIdleMin, double ovenWaitMin, Double intervalStdMin,
                      double maxOverholdMin, int violations) {}
    public record Result(long seed, int ovenCount, String seriality, int failureMin,
                         double fromMin, double windowMin, double deltaMin, double toleranceMin,
                         List<Row> rows) {}

    public static Result run(int failureMin) {
        if (failureMin != 30 && failureMin != 60 && failureMin != 120)
            throw new IllegalArgumentException("Длительность отказа: 30, 60 или 120 мин");
        var cfg = new SimConfig(69, "9-2", 840, 830, 5,
                1.26, 2.0, 1.0, 1.0, 0.0, failureMin,
                1.0, 2.0, 5.0, 40.0, 0.0, 30, 42L);
        var base = new Simulator(cfg);
        base.advance(13);
        base.injectFailure(Simulator.FailureType.PUSH_JAM);
        base.advance(120);
        double from = base.simMinutes(), to = from + 1680;
        var snapshot = base.exportState();
        List<Row> rows = new ArrayList<>();
        for (var algorithm : ScheduleAlgorithms.all()) {
            var copy = Simulator.restore(snapshot);
            while (copy.simMinutes() < to - 1e-9) {
                var plan = algorithm.build(ScheduleInput.of(copy, Integer.MAX_VALUE));
                copy.setPlan(plan);
                long step = (long) Math.min(Math.ceil(plan[plan.length - 1]), Math.ceil(to)) - (long) copy.simMinutes();
                if (step <= 0) throw new IllegalStateException("План не продвигает модельное время");
                copy.advance(step);
            }
            var m = Metrics.compute(copy, from, to, cfg.toleranceMin(), cfg.cokingMin(), cfg.loadMin());
            // No excluded ovens or skipped slots in this controlled scenario. Use a single
            // reference grid for all algorithms, not each algorithm's recalculated plan.
            if (copy.skipped() != 0) throw new IllegalStateException("Общая сетка неприменима при пропусках слотов");
            var history = copy.dischargeHistory();
            int commonLate = 0;
            double commonDelay = 0;
            for (int i = 0; i < history.size(); i++) {
                var r = history.get(i);
                if (r.actualMin() < from - 1e-9 || r.actualMin() > to + 1e-9) continue;
                double d = r.actualMin() - (i + 1) * copy.deltaMin();
                if (d > cfg.toleranceMin() + 1e-9) commonLate++;
                commonDelay += Math.max(0, d);
            }
            rows.add(new Row(algorithm.code(), algorithm.title(), m.totalDischarges(), m.lateCount(),
                    m.totalDelayMin(), commonLate, commonDelay, m.machineIdleMin(), m.ovenWaitMin(),
                    Double.isFinite(m.intervalStdMin()) ? m.intervalStdMin() : null,
                    m.maxOverholdMin(), m.violations()));
        }
        return new Result(cfg.seed(), cfg.ovenCount(), cfg.seriality(), failureMin, from, to-from,
                base.deltaMin(), cfg.toleranceMin(), List.copyOf(rows));
    }
}
