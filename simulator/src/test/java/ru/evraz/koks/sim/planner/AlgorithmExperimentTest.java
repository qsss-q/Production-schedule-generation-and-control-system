package ru.evraz.koks.sim.planner;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AlgorithmExperimentTest {
    @Test void repeatableScenarios() {
        for (int duration : new int[]{30,60,120}) {
            var result = AlgorithmExperiment.run(duration);
            assertEquals(result, AlgorithmExperiment.run(duration));
            assertEquals(3, result.rows().size());
            for (var row : result.rows()) {
                assertTrue(row.discharges() > 0);
                assertTrue(row.commonLate() <= row.discharges());
                assertTrue(row.ownLate() <= row.discharges());
            }
        }
    }
    @Test void reference60Minutes() {
        var rows = AlgorithmExperiment.run(60).rows();
        assertEquals(138, rows.get(0).discharges());
        assertEquals(138, rows.get(1).discharges());
        assertEquals(137, rows.get(2).discharges());
        assertEquals(46, rows.get(1).commonLate());
        assertEquals(0, rows.get(1).ownLate());
        assertEquals(4.9149186, rows.get(2).intervalStdMin(), 1e-6);
    }
    @Test void invalidDuration() { assertThrows(IllegalArgumentException.class, () -> AlgorithmExperiment.run(0)); }
}
